import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  Prisma,
  UserStatus,
  VisitChallengeStatus,
  VisitPassStatus,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import { runWithTxRetry } from '../../common/services/staff-authorization.service';
import { generateSecureToken, sha256 } from '../../common/utilities/crypto.util';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import {
  CreatePreSessionDto,
  CustomerLogoutDto,
  RegisterAnonymousCustomerDto,
} from './dto/customer-auth.dto';

@Injectable()
export class CustomerAuthService {
  private readonly sessionTtlDays: number;
  private readonly preSessionTtlHours: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly auditService: AuditService,
  ) {
    this.sessionTtlDays = Number(
      this.configService.get('CUSTOMER_SESSION_TTL_DAYS', 30),
    );
    this.preSessionTtlHours = Number(
      this.configService.get('CUSTOMER_PRE_SESSION_TTL_HOURS', 24),
    );
  }

  getSessionMaxAgeMs(): number {
    return this.sessionTtlDays * 24 * 60 * 60 * 1000;
  }

  getPreSessionMaxAgeMs(): number {
    return this.preSessionTtlHours * 60 * 60 * 1000;
  }

  /**
   * Creates or reuses a temporary pre-registration session (`customerId = null`)
   * so visitors scanning a Cafe QR do not create abandoned User rows before check-in.
   */
  async createOrReusePreSession(
    dto: CreatePreSessionDto,
    existingRawToken?: string,
    ipAddress?: string,
    userAgent?: string,
  ) {
    const now = new Date();
    const displayName = dto.displayName?.trim() || null;

    if (existingRawToken) {
      const existing = await this.findActiveSessionByRawToken(existingRawToken);
      if (existing) {
        if (displayName && !existing.customerId && existing.pendingDisplayName !== displayName) {
          await this.prisma.anonymousSession.update({
            where: { id: existing.id },
            data: { pendingDisplayName: displayName },
          });
        }
        return {
          sessionToken: null as string | null, // Keep existing cookie
          maxAgeMs: existing.customerId
            ? this.getSessionMaxAgeMs()
            : this.getPreSessionMaxAgeMs(),
          session: {
            id: existing.id,
            isPreSession: !existing.customerId,
            displayName:
              existing.customer?.fullName ??
              displayName ??
              existing.pendingDisplayName ??
              null,
            expiresAt: existing.expiresAt,
          },
        };
      }
    }

    const rawToken = `cs_${generateSecureToken(32)}`;
    const tokenHash = sha256(rawToken);
    const expiresAt = new Date(now.getTime() + this.getPreSessionMaxAgeMs());

    try {
      const created = await this.prisma.anonymousSession.create({
        data: {
          customerId: null,
          pendingDisplayName: displayName,
          familyId: randomUUID(),
          tokenHash,
          idempotencyKey: dto.idempotencyKey?.trim() || null,
          ipAddress: ipAddress ?? null,
          userAgent: userAgent ? userAgent.slice(0, 255) : null,
          expiresAt,
        },
      });

      return {
        sessionToken: rawToken,
        maxAgeMs: this.getPreSessionMaxAgeMs(),
        session: {
          id: created.id,
          isPreSession: true,
          displayName: created.pendingDisplayName,
          expiresAt: created.expiresAt,
        },
      };
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002' &&
        dto.idempotencyKey
      ) {
        throw new ConflictException(
          'Pre-session idempotency key already used',
        );
      }
      throw error;
    }
  }

  /**
   * Registers an anonymous customer with display name only.
   * - Generates Customer UUID on the server.
   * - Prevents duplicate account creation on retries via idempotencyKey and active session checks.
   * - Upgrades an existing pre-registration session if present, rotating its token.
   */
  async registerAnonymous(
    dto: RegisterAnonymousCustomerDto,
    existingRawToken?: string,
    ipAddress?: string,
    userAgent?: string,
  ) {
    const displayName = dto.displayName.trim();
    if (!displayName || displayName.length > 80) {
      throw new BadRequestException(
        'Display name must be between 1 and 80 characters',
      );
    }

    const idempotencyKey = dto.idempotencyKey?.trim() || null;
    const now = new Date();
    const expiresAt = new Date(now.getTime() + this.getSessionMaxAgeMs());

    // If caller already has a valid registered session, return it idempotently (no duplicate account)
    if (existingRawToken) {
      const active = await this.findActiveSessionByRawToken(existingRawToken);
      if (active?.customer) {
        return {
          sessionToken: null as string | null,
          maxAgeMs: this.getSessionMaxAgeMs(),
          idempotentReplay: true,
          customer: {
            displayName: active.customer.fullName,
            isAnonymous: true,
            createdAt: active.customer.createdAt,
          },
          expiresAt: active.expiresAt,
        };
      }
    }

    // Check idempotency key to prevent duplicate account creation during retries
    if (idempotencyKey) {
      const existingByKey = await this.prisma.anonymousSession.findUnique({
        where: { idempotencyKey },
        include: {
          customer: {
            select: {
              id: true,
              fullName: true,
              isAnonymous: true,
              createdAt: true,
              status: true,
              deletedAt: true,
            },
          },
        },
      });

      if (existingByKey) {
        // Never leak another user's session token; only allow idempotent replay if
        // the caller holds the matching session or if the same key was retried with same displayName
        if (
          existingByKey.customer &&
          existingByKey.customer.fullName === displayName &&
          existingByKey.revokedAt === null &&
          existingByKey.expiresAt > now
        ) {
          return {
            sessionToken: null as string | null,
            maxAgeMs: this.getSessionMaxAgeMs(),
            idempotentReplay: true,
            customer: {
              displayName: existingByKey.customer.fullName,
              isAnonymous: true,
              createdAt: existingByKey.customer.createdAt,
            },
            expiresAt: existingByKey.expiresAt,
          };
        }

        throw new ConflictException(
          'Registration idempotency key was already used',
        );
      }
    }

    const rawToken = `cs_${generateSecureToken(32)}`;
    const tokenHash = sha256(rawToken);

    const result = await runWithTxRetry(() =>
      this.prisma.$transaction(async (tx) => {
        // Check if upgrading an existing pre-registration session
        let preSession: {
          id: string;
          familyId: string;
          customerId: string | null;
          revokedAt: Date | null;
          expiresAt: Date;
        } | null = null;

        if (existingRawToken) {
          const existingHash = sha256(existingRawToken);
          await tx.$queryRaw`
            SELECT "id" FROM "anonymous_sessions" WHERE "token_hash" = ${existingHash} FOR UPDATE
          `;
          preSession = await tx.anonymousSession.findUnique({
            where: { tokenHash: existingHash },
            select: {
              id: true,
              familyId: true,
              customerId: true,
              revokedAt: true,
              expiresAt: true,
            },
          });

          if (
            preSession &&
            (preSession.revokedAt !== null || preSession.expiresAt <= now)
          ) {
            preSession = null;
          }
        }

        const customer = await tx.user.create({
          data: {
            fullName: displayName,
            email: null,
            phone: null,
            passwordHash: null,
            isAnonymous: true,
          },
          select: {
            id: true,
            fullName: true,
            isAnonymous: true,
            createdAt: true,
          },
        });

        const familyId = preSession?.familyId ?? randomUUID();

        const newSession = await tx.anonymousSession.create({
          data: {
            customerId: customer.id,
            pendingDisplayName: null,
            familyId,
            tokenHash,
            idempotencyKey,
            ipAddress: ipAddress ?? null,
            userAgent: userAgent ? userAgent.slice(0, 255) : null,
            expiresAt,
            lastRotatedAt: preSession ? now : null,
          },
        });

        if (preSession && !preSession.customerId) {
          // Rotate pre-session into registered session & migrate active challenges/passes
          await tx.anonymousSession.update({
            where: { id: preSession.id },
            data: {
              customerId: customer.id,
              revokedAt: now,
              usedAt: now,
              replacedBySessionId: newSession.id,
            },
          });

          await tx.visitChallenge.updateMany({
            where: {
              sessionId: preSession.id,
              status: VisitChallengeStatus.ACTIVE,
            },
            data: {
              sessionId: newSession.id,
              customerId: customer.id,
            },
          });

          await tx.visitPass.updateMany({
            where: {
              sessionId: preSession.id,
              status: VisitPassStatus.ISSUED,
            },
            data: {
              sessionId: newSession.id,
              customerId: customer.id,
            },
          });
        }

        return { customer, session: newSession };
      }),
    );

    await this.auditService.log({
      actorId: result.customer.id,
      actorRole: 'ANONYMOUS_CUSTOMER',
      action: 'CUSTOMER_ANONYMOUS_REGISTERED',
      entityType: 'User',
      entityId: result.customer.id,
      metadata: {
        isAnonymous: true,
        sessionId: result.session.id,
      },
      ipAddress,
    });

    return {
      sessionToken: rawToken,
      maxAgeMs: this.getSessionMaxAgeMs(),
      idempotentReplay: false,
      customer: {
        displayName: result.customer.fullName,
        isAnonymous: true,
        createdAt: result.customer.createdAt,
      },
      expiresAt: result.session.expiresAt,
    };
  }

  /**
   * Rotates an active anonymous session token with family-scoped replay/reuse detection.
   */
  async rotateSession(
    rawToken: string | undefined,
    ipAddress?: string,
    userAgent?: string,
  ) {
    if (!rawToken) {
      throw new UnauthorizedException('Customer session cookie is required');
    }

    const tokenHash = sha256(rawToken);
    const now = new Date();
    const newRawToken = `cs_${generateSecureToken(32)}`;
    const newTokenHash = sha256(newRawToken);

    const outcome = await runWithTxRetry(() =>
      this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`
          SELECT "id" FROM "anonymous_sessions" WHERE "token_hash" = ${tokenHash} FOR UPDATE
        `;

        const stored = await tx.anonymousSession.findUnique({
          where: { tokenHash },
          include: {
            customer: {
              select: {
                id: true,
                fullName: true,
                status: true,
                deletedAt: true,
              },
            },
          },
        });

        if (!stored) {
          throw new UnauthorizedException('Customer session not recognized');
        }

        if (
          stored.customer &&
          (stored.customer.deletedAt !== null ||
            stored.customer.status !== UserStatus.ACTIVE)
        ) {
          throw new UnauthorizedException('Customer account is inactive');
        }

        if (stored.expiresAt <= now) {
          throw new UnauthorizedException('Customer session expired');
        }

        if (stored.revokedAt) {
          return {
            status: 'REUSE_DETECTED' as const,
            familyId: stored.familyId,
            customerId: stored.customerId,
          };
        }

        const nextExpiresAt = new Date(
          now.getTime() +
            (stored.customerId
              ? this.getSessionMaxAgeMs()
              : this.getPreSessionMaxAgeMs()),
        );

        const replacement = await tx.anonymousSession.create({
          data: {
            customerId: stored.customerId,
            pendingDisplayName: stored.pendingDisplayName,
            familyId: stored.familyId,
            tokenHash: newTokenHash,
            ipAddress: ipAddress ?? stored.ipAddress,
            userAgent: userAgent ? userAgent.slice(0, 255) : stored.userAgent,
            expiresAt: nextExpiresAt,
            lastRotatedAt: now,
          },
        });

        const updated = await tx.anonymousSession.updateMany({
          where: { id: stored.id, revokedAt: null },
          data: {
            revokedAt: now,
            usedAt: now,
            replacedBySessionId: replacement.id,
          },
        });

        if (updated.count !== 1) {
          throw new ConflictException('Session was rotated concurrently');
        }

        // Re-bind active challenges & passes to the rotated session
        await tx.visitChallenge.updateMany({
          where: {
            sessionId: stored.id,
            status: VisitChallengeStatus.ACTIVE,
          },
          data: { sessionId: replacement.id },
        });

        await tx.visitPass.updateMany({
          where: {
            sessionId: stored.id,
            status: VisitPassStatus.ISSUED,
          },
          data: { sessionId: replacement.id },
        });

        return {
          status: 'ROTATED' as const,
          sessionToken: newRawToken,
          maxAgeMs: stored.customerId
            ? this.getSessionMaxAgeMs()
            : this.getPreSessionMaxAgeMs(),
          session: replacement,
          customer: stored.customer,
        };
      }),
    );

    if (outcome.status === 'REUSE_DETECTED') {
      await this.prisma.anonymousSession.updateMany({
        where: {
          familyId: outcome.familyId,
          revokedAt: null,
        },
        data: { revokedAt: now },
      });

      await this.auditService.log({
        actorId: outcome.customerId ?? undefined,
        actorRole: 'ANONYMOUS_CUSTOMER',
        action: 'CUSTOMER_SESSION_REUSE_DETECTED',
        entityType: 'AnonymousSession',
        entityId: outcome.familyId,
        status: 'FAILURE',
        metadata: { familyId: outcome.familyId },
        ipAddress,
      });

      throw new UnauthorizedException(
        'Session token reuse detected. Session family has been revoked.',
      );
    }

    await this.auditService.log({
      actorId: outcome.session.customerId ?? undefined,
      actorRole: 'ANONYMOUS_CUSTOMER',
      action: 'CUSTOMER_SESSION_ROTATED',
      entityType: 'AnonymousSession',
      entityId: outcome.session.id,
      ipAddress,
    });

    return {
      sessionToken: outcome.sessionToken,
      maxAgeMs: outcome.maxAgeMs,
      isPreSession: !outcome.session.customerId,
      customer: outcome.customer
        ? {
            displayName: outcome.customer.fullName,
            isAnonymous: true,
          }
        : null,
      expiresAt: outcome.session.expiresAt,
    };
  }

  async logout(
    rawToken: string | undefined,
    dto: CustomerLogoutDto,
    ipAddress?: string,
  ) {
    if (!rawToken) {
      return { message: 'Logged out successfully' };
    }

    const tokenHash = sha256(rawToken);
    const stored = await this.prisma.anonymousSession.findUnique({
      where: { tokenHash },
      select: { id: true, familyId: true, customerId: true },
    });

    if (stored) {
      const now = new Date();
      if (dto.allDevices && stored.customerId) {
        await this.prisma.anonymousSession.updateMany({
          where: { customerId: stored.customerId, revokedAt: null },
          data: { revokedAt: now },
        });
      } else {
        await this.prisma.anonymousSession.updateMany({
          where: { familyId: stored.familyId, revokedAt: null },
          data: { revokedAt: now },
        });
      }

      await this.auditService.log({
        actorId: stored.customerId ?? undefined,
        actorRole: 'ANONYMOUS_CUSTOMER',
        action: 'CUSTOMER_SESSION_LOGOUT',
        entityType: 'AnonymousSession',
        entityId: stored.id,
        metadata: { allDevices: Boolean(dto.allDevices) },
        ipAddress,
      });
    }

    return { message: 'Logged out successfully' };
  }

  async getSessionState(rawToken: string | undefined) {
    if (!rawToken) {
      return {
        authenticated: false,
        isPreSession: false,
        customer: null,
        expiresAt: null,
      };
    }

    const session = await this.findActiveSessionByRawToken(rawToken);
    if (!session) {
      return {
        authenticated: false,
        isPreSession: false,
        customer: null,
        expiresAt: null,
      };
    }

    return {
      authenticated: Boolean(session.customerId),
      isPreSession: !session.customerId,
      customer: session.customer
        ? {
            displayName: session.customer.fullName,
            isAnonymous: session.customer.isAnonymous,
            createdAt: session.customer.createdAt,
          }
        : session.pendingDisplayName
          ? {
              displayName: session.pendingDisplayName,
              isAnonymous: true,
              createdAt: null,
            }
          : null,
      expiresAt: session.expiresAt,
    };
  }

  async findActiveSessionByRawToken(rawToken: string) {
    const tokenHash = sha256(rawToken);
    const now = new Date();
    const session = await this.prisma.anonymousSession.findUnique({
      where: { tokenHash },
      include: {
        customer: {
          select: {
            id: true,
            fullName: true,
            isAnonymous: true,
            status: true,
            deletedAt: true,
            createdAt: true,
          },
        },
      },
    });

    if (
      !session ||
      session.revokedAt !== null ||
      session.expiresAt <= now
    ) {
      return null;
    }

    if (
      session.customer &&
      (session.customer.deletedAt !== null ||
        session.customer.status !== UserStatus.ACTIVE)
    ) {
      return null;
    }

    return session;
  }

  /**
   * Materializes an anonymous User inside an active DB transaction when a
   * pre-registration session completes its first check-in.
   */
  async materializeCustomerForSessionTx(
    tx: Prisma.TransactionClient,
    sessionId: string,
    displayNameInput?: string,
  ): Promise<{ customerId: string; displayName: string; newlyCreated: boolean }> {
    await tx.$queryRaw`
      SELECT "id" FROM "anonymous_sessions" WHERE "id" = ${sessionId}::uuid FOR UPDATE
    `;

    const session = await tx.anonymousSession.findUnique({
      where: { id: sessionId },
      include: {
        customer: {
          select: { id: true, fullName: true, status: true, deletedAt: true },
        },
      },
    });

    if (!session || session.revokedAt !== null || session.expiresAt <= new Date()) {
      throw new UnauthorizedException('Customer session is invalid or expired');
    }

    if (session.customer) {
      if (
        session.customer.deletedAt !== null ||
        session.customer.status !== UserStatus.ACTIVE
      ) {
        throw new UnauthorizedException('Customer account is inactive');
      }
      return {
        customerId: session.customer.id,
        displayName: session.customer.fullName,
        newlyCreated: false,
      };
    }

    const displayName = (
      displayNameInput?.trim() ||
      session.pendingDisplayName?.trim() ||
      ''
    );

    if (!displayName || displayName.length > 80) {
      throw new BadRequestException(
        'Display name is required to complete registration and check-in',
      );
    }

    const customer = await tx.user.create({
      data: {
        fullName: displayName,
        email: null,
        phone: null,
        passwordHash: null,
        isAnonymous: true,
      },
      select: { id: true, fullName: true },
    });

    const newExpiresAt = new Date(Date.now() + this.getSessionMaxAgeMs());

    await tx.anonymousSession.update({
      where: { id: session.id },
      data: {
        customerId: customer.id,
        pendingDisplayName: null,
        expiresAt: newExpiresAt,
      },
    });

    return {
      customerId: customer.id,
      displayName: customer.fullName,
      newlyCreated: true,
    };
  }
}
