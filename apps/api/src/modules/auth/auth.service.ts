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
import { createHash, randomBytes, randomUUID } from 'crypto';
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

    if (!user || !user.passwordHash || user.isAnonymous) {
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
    // Stamp arrival time BEFORE JWT verification and DB row locking so truly concurrent
    // in-flight requests (multi-tab races) are deterministically distinguished from
    // post-response sequential replay attacks.
    const requestReceivedAt = new Date();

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

    const outcome = await runWithTxRetry(() =>
      this.prisma.$transaction(async (tx) => {
        // Acquire exclusive row lock on the refresh token row to serialize concurrent callers
        await tx.$queryRaw`
          SELECT "id" FROM "refresh_tokens" WHERE "token_hash" = ${tokenHash} FOR UPDATE
        `;

        const storedToken = await tx.refreshToken.findUnique({
          where: { tokenHash },
          include: {
            user: true,
            replacedBy: {
              select: { id: true, revokedAt: true, expiresAt: true },
            },
          },
        });

        if (!storedToken) {
          throw new UnauthorizedException('Refresh token not recognized');
        }

        const now = new Date();

        if (
          storedToken.user.deletedAt !== null ||
          storedToken.user.status !== UserStatus.ACTIVE
        ) {
          throw new UnauthorizedException('Account is inactive');
        }

        if (storedToken.expiresAt < now) {
          throw new UnauthorizedException('Refresh token expired');
        }

        if (storedToken.revokedAt) {
          // Concurrent multi-tab race: request arrived within the bounded concurrent rotation
          // grace window (default 250ms) while the replacement token is still unused/active.
          // Do NOT revoke the winning token/family; once the grace window elapses OR the
          // replacement token is used/revoked, any replay triggers family-scoped revocation.
          const concurrentGraceMs = Number(
            this.configService.get('REFRESH_CONCURRENT_GRACE_MS', 250),
          );
          const isConcurrentInFlightRace =
            storedToken.usedAt !== null &&
            storedToken.replacedBy !== null &&
            storedToken.replacedBy.revokedAt === null &&
            requestReceivedAt.getTime() - storedToken.usedAt.getTime() <=
              concurrentGraceMs;

          if (isConcurrentInFlightRace) {
            return {
              status: 'CONCURRENT_CONFLICT' as const,
            };
          }

          return {
            status: 'REUSE_DETECTED' as const,
            userId: storedToken.userId,
            familyId: storedToken.familyId,
          };
        }

        // Issue replacement token within the exact same familyId
        const { tokenId: replacementTokenId, ...tokens } =
          await this.issueTokenPairWithMeta(
            storedToken.user.id,
            storedToken.user.platformRole,
            storedToken.deviceInfo ?? undefined,
            ipAddress,
            storedToken.familyId,
            tx,
          );

        const rotatedAt = new Date();
        const consumed = await tx.refreshToken.updateMany({
          where: {
            id: storedToken.id,
            revokedAt: null,
          },
          data: {
            revokedAt: rotatedAt,
            usedAt: rotatedAt,
            replacedByTokenId: replacementTokenId,
          },
        });

        if (consumed.count !== 1) {
          return {
            status: 'CONCURRENT_CONFLICT' as const,
          };
        }

        return {
          status: 'ROTATED' as const,
          tokens,
        };
      }),
    );

    if (outcome.status === 'CONCURRENT_CONFLICT') {
      throw new ConflictException({
        code: 'REFRESH_CONCURRENT_ROTATION',
        message:
          'Refresh token was already rotated concurrently; retry with the updated session.',
      });
    }

    if (outcome.status === 'REUSE_DETECTED') {
      // Family-scoped reuse detection: revoke ONLY the compromised token family,
      // preserving unrelated active device sessions for the user.
      await this.prisma.refreshToken.updateMany({
        where: {
          userId: outcome.userId,
          familyId: outcome.familyId,
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      });
      await this.auditService.log({
        actorId: outcome.userId,
        action: 'AUTH_REFRESH_REUSE_DETECTED',
        entityType: 'User',
        entityId: outcome.userId,
        metadata: { familyId: outcome.familyId },
        ipAddress,
      });
      throw new UnauthorizedException(
        'Refresh token reuse detected. Session family has been revoked.',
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
      const token = await this.prisma.refreshToken.findFirst({
        where: { userId, tokenHash },
        select: { familyId: true },
      });
      if (token) {
        await this.prisma.refreshToken.updateMany({
          where: { userId, familyId: token.familyId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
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
    const { tokenId: _tokenId, ...tokens } = await this.issueTokenPairWithMeta(
      userId,
      platformRole,
      deviceInfo,
      ipAddress,
      randomUUID(),
      tx,
    );
    return tokens;
  }

  private async issueTokenPairWithMeta(
    userId: string,
    platformRole: string,
    deviceInfo?: string,
    ipAddress?: string,
    familyId: string = randomUUID(),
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
        { sub: userId, role: platformRole, type: 'refresh', jti, fam: familyId },
        { secret: refreshSecret, expiresIn: refreshExpiresIn as any },
      ),
    ]);

    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + REFRESH_TOKEN_TTL_DAYS);

    const db = tx ?? this.prisma;
    const created = await db.refreshToken.create({
      data: {
        userId,
        familyId,
        tokenHash: this.hashToken(refreshToken),
        deviceInfo: deviceInfo ?? null,
        ipAddress: ipAddress ?? null,
        expiresAt,
      },
      select: { id: true },
    });

    return {
      tokenId: created.id,
      accessToken,
      refreshToken,
      tokenType: 'Bearer',
    };
  }

  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }
}
