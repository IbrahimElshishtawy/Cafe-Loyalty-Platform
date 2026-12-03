import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Prisma, UserStatus } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'crypto';
import { runWithTxRetry } from '../../common/services/staff-authorization.service';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { LoginDto } from './dto/login.dto';
import { LogoutDto, RefreshTokenDto } from './dto/refresh.dto';
import { RegisterDto } from './dto/register.dto';
import { JwtPayload } from './strategies/jwt.strategy';

const REFRESH_TOKEN_TTL_DAYS = 7;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly auditService: AuditService,
  ) {}

  async register(dto: RegisterDto, ipAddress?: string) {
    const email = dto.email?.trim().toLowerCase() || null;
    const phone = dto.phone?.trim() || null;

    if (!email && !phone) {
      throw new BadRequestException(
        'Either email or phone number must be provided',
      );
    }

    const existing = await this.prisma.user.findFirst({
      where: {
        OR: [
          ...(email ? [{ email }] : []),
          ...(phone ? [{ phone }] : []),
        ],
      },
      select: { id: true },
    });

    if (existing) {
      throw new ConflictException(
        'An account with this email or phone already exists',
      );
    }

    const passwordHash = await bcrypt.hash(dto.password, 12);
    const user = await this.prisma.user.create({
      data: {
        fullName: dto.fullName.trim(),
        email,
        phone,
        passwordHash,
      },
      select: {
        id: true,
        fullName: true,
        email: true,
        phone: true,
        platformRole: true,
        status: true,
        createdAt: true,
      },
    });

    const tokens = await this.issueTokenPair(
      user.id,
      user.platformRole,
      dto.deviceInfo,
      ipAddress,
    );

    await this.auditService.log({
      actorId: user.id,
      action: 'AUTH_REGISTER',
      entityType: 'User',
      entityId: user.id,
      ipAddress,
    });

    return { user, ...tokens };
  }

  async login(dto: LoginDto, ipAddress?: string) {
    const identifier = dto.identifier.trim();
    const normalizedEmail = identifier.toLowerCase();

    const user = await this.prisma.user.findFirst({
      where: {
        deletedAt: null,
        OR: [{ email: normalizedEmail }, { phone: identifier }],
      },
    });

    if (!user) {
      throw new UnauthorizedException('Invalid credentials');
    }

    if (user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException('Account is suspended or inactive');
    }

    const isPasswordValid = await bcrypt.compare(
      dto.password,
      user.passwordHash,
    );
    if (!isPasswordValid) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const tokens = await this.issueTokenPair(
      user.id,
      user.platformRole,
      dto.deviceInfo,
      ipAddress,
    );

    await this.auditService.log({
      actorId: user.id,
      action: 'AUTH_LOGIN',
      entityType: 'User',
      entityId: user.id,
      ipAddress,
    });

    return {
      user: {
        id: user.id,
        fullName: user.fullName,
        email: user.email,
        phone: user.phone,
        platformRole: user.platformRole,
        status: user.status,
      },
      ...tokens,
    };
  }

  async refresh(dto: RefreshTokenDto, ipAddress?: string) {
    if (!dto.refreshToken) {
      throw new UnauthorizedException('Refresh token is required');
    }

    const refreshSecret =
      this.configService.getOrThrow<string>('JWT_REFRESH_SECRET');

    let payload: JwtPayload;
    try {
      payload = await this.jwtService.verifyAsync<JwtPayload>(
        dto.refreshToken,
        { secret: refreshSecret },
      );
    } catch {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    if (payload.type !== 'refresh') {
      throw new UnauthorizedException('Invalid token type');
    }

    const tokenHash = this.hashToken(dto.refreshToken);
    const now = new Date();

    const outcome = await runWithTxRetry(() =>
      this.prisma.$transaction(async (tx) => {
        const storedToken = await tx.refreshToken.findUnique({
          where: { tokenHash },
          include: { user: true },
        });

        if (!storedToken) {
          throw new UnauthorizedException('Refresh token not recognized');
        }

        if (storedToken.revokedAt) {
          return {
            status: 'REUSE_DETECTED' as const,
            userId: storedToken.userId,
          };
        }

        if (storedToken.expiresAt < now) {
          throw new UnauthorizedException('Refresh token expired');
        }

        if (
          storedToken.user.deletedAt !== null ||
          storedToken.user.status !== UserStatus.ACTIVE
        ) {
          throw new UnauthorizedException('Account is inactive');
        }

        // Atomic single-use consumption: only one concurrent caller can claim revokedAt: null
        const consumed = await tx.refreshToken.updateMany({
          where: {
            id: storedToken.id,
            revokedAt: null,
          },
          data: {
            revokedAt: now,
          },
        });

        if (consumed.count !== 1) {
          return {
            status: 'REUSE_DETECTED' as const,
            userId: storedToken.userId,
          };
        }

        const tokens = await this.issueTokenPair(
          storedToken.user.id,
          storedToken.user.platformRole,
          storedToken.deviceInfo ?? undefined,
          ipAddress,
          tx,
        );

        return {
          status: 'ROTATED' as const,
          tokens,
        };
      }),
    );

    if (outcome.status === 'REUSE_DETECTED') {
      // Reuse detection persisted outside the rolled-back/read-only path: revoke all user sessions
      await this.prisma.refreshToken.updateMany({
        where: { userId: outcome.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await this.auditService.log({
        actorId: outcome.userId,
        action: 'AUTH_REFRESH_REUSE_DETECTED',
        entityType: 'User',
        entityId: outcome.userId,
        ipAddress,
      });
      throw new UnauthorizedException(
        'Refresh token reuse detected. All sessions have been revoked.',
      );
    }

    return outcome.tokens;
  }

  async logout(userId: string, dto: LogoutDto, ipAddress?: string) {
    if (dto.allDevices || !dto.refreshToken) {
      await this.prisma.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    } else {
      const tokenHash = this.hashToken(dto.refreshToken);
      await this.prisma.refreshToken.updateMany({
        where: { userId, tokenHash, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }

    await this.auditService.log({
      actorId: userId,
      action: 'AUTH_LOGOUT',
      entityType: 'User',
      entityId: userId,
      metadata: { allDevices: Boolean(dto.allDevices || !dto.refreshToken) },
      ipAddress,
    });

    return { message: 'Logged out successfully' };
  }

  async getProfile(userId: string) {
    return this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        id: true,
        fullName: true,
        email: true,
        phone: true,
        platformRole: true,
        status: true,
        createdAt: true,
        tenantMemberships: {
          select: {
            tenantId: true,
            role: true,
            status: true,
            branchId: true,
            tenant: {
              select: {
                id: true,
                name: true,
                slug: true,
                status: true,
              },
            },
          },
        },
      },
    });
  }

  private async issueTokenPair(
    userId: string,
    platformRole: string,
    deviceInfo?: string,
    ipAddress?: string,
    tx?: Prisma.TransactionClient,
  ) {
    const accessSecret =
      this.configService.getOrThrow<string>('JWT_ACCESS_SECRET');
    const accessExpiresIn = this.configService.get<string>(
      'JWT_ACCESS_EXPIRES_IN',
      '15m',
    );
    const refreshSecret =
      this.configService.getOrThrow<string>('JWT_REFRESH_SECRET');
    const refreshExpiresIn = this.configService.get<string>(
      'JWT_REFRESH_EXPIRES_IN',
      '7d',
    );

    const jti = randomBytes(16).toString('hex');

    const [accessToken, refreshToken] = await Promise.all([
      this.jwtService.signAsync(
        { sub: userId, role: platformRole, type: 'access' },
        { secret: accessSecret, expiresIn: accessExpiresIn as any },
      ),
      this.jwtService.signAsync(
        { sub: userId, role: platformRole, type: 'refresh', jti },
        { secret: refreshSecret, expiresIn: refreshExpiresIn as any },
      ),
    ]);

    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + REFRESH_TOKEN_TTL_DAYS);

    const db = tx ?? this.prisma;
    await db.refreshToken.create({
      data: {
        userId,
        tokenHash: this.hashToken(refreshToken),
        deviceInfo: deviceInfo ?? null,
        ipAddress: ipAddress ?? null,
        expiresAt,
      },
    });

    return {
      accessToken,
      refreshToken,
      tokenType: 'Bearer',
    };
  }

  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }
}
