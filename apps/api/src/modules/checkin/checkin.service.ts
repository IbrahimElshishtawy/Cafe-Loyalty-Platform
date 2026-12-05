import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  BranchStatus,
  CafeStatus,
  LoyaltyAllocationType,
  LoyaltyProgramStatus,
  LoyaltyProgramType,
  LoyaltyProgressEventType,
  LoyaltyTransactionType,
  MembershipStatus,
  Prisma,
  TenantRole,
  TenantStatus,
  VisitChallengeStatus,
  VisitEventType,
  VisitPassStatus,
  VisitSource,
  VisitStatus,
  VisitVerificationMethod,
} from '@prisma/client';
import { randomBytes } from 'crypto';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import {
  StaffAuthorizationService,
  runWithTxRetry,
} from '../../common/services/staff-authorization.service';
import { generateSecureToken, sha256 } from '../../common/utilities/crypto.util';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { CustomerAuthService } from '../customer-auth/customer-auth.service';
import { LoyaltyExpirationService } from '../loyalty/loyalty-expiration.service';
import {
  PointsProgramConfig,
  validateProgramConfiguration,
} from '../loyalty/loyalty-program.config';
import {
  CreateVisitChallengeDto,
  GpsCheckinDto,
  IssueVisitPassDto,
  RedeemVisitPassDto,
  RequestFallbackQrDto,
} from './dto/checkin.dto';
import { haversineDistanceMeters, validateGpsReading } from './gps.util';

@Injectable()
export class CheckinService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly staffAuth: StaffAuthorizationService,
    private readonly customerAuth: CustomerAuthService,
    private readonly expirationService: LoyaltyExpirationService,
    private readonly auditService: AuditService,
  ) {}

  private getDefaultRadiusMeters(): number {
    return Number(this.configService.get('CHECKIN_ALLOWED_RADIUS_METERS', 50));
  }

  private getDefaultMaxAccuracyMeters(): number {
    return Number(this.configService.get('CHECKIN_MAX_ACCURACY_METERS', 50));
  }

  private getDefaultMaxLocationAgeSeconds(): number {
    return Number(
      this.configService.get('CHECKIN_MAX_LOCATION_AGE_SECONDS', 15),
    );
  }

  private getDefaultChallengeTtlSeconds(): number {
    return Number(this.configService.get('CHECKIN_CHALLENGE_TTL_SECONDS', 120));
  }

  private getVisitPassTtlSeconds(): number {
    const raw = Number(this.configService.get('VISIT_PASS_TTL_SECONDS', 90));
    return Math.min(120, Math.max(60, Number.isFinite(raw) ? raw : 90));
  }

  private getCooldownMinutes(): number {
    return Number(this.configService.get('VISIT_COOLDOWN_MINUTES', 30));
  }

  private getCashierHourlyLimit(): number {
    return Number(this.configService.get('CASHIER_PASS_MAX_PER_HOUR', 30));
  }

  private getCashierDailyLimit(): number {
    return Number(this.configService.get('CASHIER_PASS_MAX_PER_DAY', 150));
  }

  private getCashierAnomalyHourlyThreshold(): number {
    return Number(
      this.configService.get('CASHIER_PASS_ANOMALY_THRESHOLD_PER_HOUR', 15),
    );
  }

  /**
   * Resolves a public non-secret Cafe + Branch QR URL and validates:
   * - Cafe exists & ACTIVE
   * - Branch exists & ACTIVE
   * - Branch belongs to Cafe & Tenant
   * - Tenant is ACTIVE or TRIAL
   * - Active LoyaltyProgram status
   */
  async resolvePublicQr(cafeCode: string, branchCode: string) {
    const { cafe, branch, activeProgram } =
      await this.resolveCafeAndBranchByPublicCodes(cafeCode, branchCode);

    const pointsPerVisit = this.extractPointsPerVisit(activeProgram);

    return {
      cafe: {
        publicCode: cafe.publicCode,
        name: cafe.name,
        description: cafe.description,
        logoUrl: cafe.logoUrl,
      },
      branch: {
        publicCode: branch.publicCode,
        name: branch.name,
        address: branch.address,
        gpsConfigured: branch.latitude !== null && branch.longitude !== null,
      },
      loyaltyProgram: activeProgram
        ? {
            active: true,
            name: activeProgram.name,
            type: activeProgram.type,
            version: activeProgram.version,
            pointsPerVisit,
          }
        : {
            active: false,
            name: null,
            type: null,
            version: null,
            pointsPerVisit: 0,
          },
      checkinConfig: {
        allowedRadiusMeters:
          branch.checkinRadiusMeters ?? this.getDefaultRadiusMeters(),
        maxAccuracyMeters:
          branch.checkinMaxAccuracyMeters ?? this.getDefaultMaxAccuracyMeters(),
        maxLocationAgeSeconds:
          branch.checkinMaxLocationAgeSeconds ??
          this.getDefaultMaxLocationAgeSeconds(),
        challengeTtlSeconds:
          branch.checkinChallengeTtlSeconds ??
          this.getDefaultChallengeTtlSeconds(),
      },
    };
  }

  /**
   * Creates a short-lived Visit Challenge bound to the customer's session and branch.
   * Never trusts cafeId/branchId from the frontend — resolves strictly from public codes.
   */
  async createChallenge(
    rawSessionToken: string | undefined,
    dto: CreateVisitChallengeDto,
    ipAddress?: string,
  ) {
    const session = await this.requireActiveSession(rawSessionToken);
    const { tenant, cafe, branch, activeProgram } =
      await this.resolveCafeAndBranchByPublicCodes(dto.cafeCode, dto.branchCode);

    if (!activeProgram) {
      throw new BadRequestException({
        code: 'INACTIVE_LOYALTY_PROGRAM',
        message: 'This cafe does not currently have an active loyalty program.',
      });
    }

    const now = new Date();
    const ttlSeconds =
      branch.checkinChallengeTtlSeconds ?? this.getDefaultChallengeTtlSeconds();
    const expiresAt = new Date(now.getTime() + ttlSeconds * 1000);

    const challenge = await this.prisma.$transaction(async (tx) => {
      // Cancel any prior active challenge for this session at this branch
      await tx.visitChallenge.updateMany({
        where: {
          sessionId: session.id,
          branchId: branch.id,
          status: VisitChallengeStatus.ACTIVE,
        },
        data: { status: VisitChallengeStatus.CANCELLED },
      });

      return tx.visitChallenge.create({
        data: {
          tenantId: tenant.id,
          cafeId: cafe.id,
          branchId: branch.id,
          sessionId: session.id,
          customerId: session.customerId,
          status: VisitChallengeStatus.ACTIVE,
          expiresAt,
        },
      });
    });

    await this.auditService.log({
      tenantId: tenant.id,
      actorId: session.customerId ?? undefined,
      actorRole: 'ANONYMOUS_CUSTOMER',
      action: 'VISIT_CHALLENGE_CREATED',
      entityType: 'VisitChallenge',
      entityId: challenge.id,
      metadata: {
        cafeId: cafe.id,
        branchId: branch.id,
        sessionId: session.id,
        ttlSeconds,
      },
      ipAddress,
    });

    return {
      challengeId: challenge.id,
      expiresAt: challenge.expiresAt,
      ttlSeconds,
      cafeName: cafe.name,
      branchName: branch.name,
      checkinConfig: {
        allowedRadiusMeters:
          branch.checkinRadiusMeters ?? this.getDefaultRadiusMeters(),
        maxAccuracyMeters:
          branch.checkinMaxAccuracyMeters ?? this.getDefaultMaxAccuracyMeters(),
        maxLocationAgeSeconds:
          branch.checkinMaxLocationAgeSeconds ??
          this.getDefaultMaxLocationAgeSeconds(),
      },
    };
  }

  /**
   * Verifies GPS coordinates server-side (Haversine, accuracy, freshness, anti-abuse)
   * and atomically records the visit + awards loyalty points/visits.
   * Minimizes coordinate retention: raw customer lat/lon are NEVER stored in the database.
   */
  async verifyGpsCheckin(
    rawSessionToken: string | undefined,
    dto: GpsCheckinDto,
    ipAddress?: string,
  ) {
    const session = await this.requireActiveSession(rawSessionToken);
    const now = new Date();

    const challenge = await this.prisma.visitChallenge.findUnique({
      where: { id: dto.challengeId },
      include: {
        branch: true,
        cafe: { include: { tenant: true } },
      },
    });

    if (!challenge) {
      throw new BadRequestException({
        code: 'CHALLENGE_NOT_FOUND',
        message: 'Check-in challenge not found. Please scan the cafe QR again.',
      });
    }

    if (challenge.sessionId !== session.id) {
      await this.auditService.log({
        tenantId: challenge.tenantId,
        actorId: session.customerId ?? undefined,
        actorRole: 'ANONYMOUS_CUSTOMER',
        action: 'CHECKIN_CHALLENGE_SESSION_MISMATCH',
        entityType: 'VisitChallenge',
        entityId: challenge.id,
        status: 'FAILURE',
        metadata: { sessionId: session.id },
        ipAddress,
      });
      throw new ForbiddenException({
        code: 'CHALLENGE_SESSION_MISMATCH',
        message: 'Check-in challenge belongs to a different session.',
      });
    }

    const requestHash = sha256(
      JSON.stringify({
        method: 'GPS',
        challengeId: challenge.id,
        branchId: challenge.branchId,
      }),
    );

    // Check idempotent replay if challenge was already consumed by this exact idempotencyKey
    if (challenge.status === VisitChallengeStatus.CONSUMED) {
      const replay = await this.findIdempotentVisitReplay(
        challenge.cafeId,
        dto.idempotencyKey,
        requestHash,
      );
      if (replay) {
        return {
          ...replay,
          idempotentReplay: true,
        };
      }
      throw new ConflictException({
        code: 'CHALLENGE_ALREADY_USED',
        message: 'This check-in challenge has already been used.',
      });
    }

    if (challenge.status !== VisitChallengeStatus.ACTIVE) {
      throw new BadRequestException({
        code: 'CHALLENGE_EXPIRED',
        message: 'Check-in challenge is no longer active. Please scan the QR again.',
      });
    }

    if (challenge.expiresAt <= now) {
      await this.prisma.visitChallenge.updateMany({
        where: { id: challenge.id, status: VisitChallengeStatus.ACTIVE },
        data: { status: VisitChallengeStatus.EXPIRED },
      });
      await this.auditService.log({
        tenantId: challenge.tenantId,
        actorId: session.customerId ?? undefined,
        actorRole: 'ANONYMOUS_CUSTOMER',
        action: 'CHECKIN_CHALLENGE_EXPIRED',
        entityType: 'VisitChallenge',
        entityId: challenge.id,
        status: 'FAILURE',
        ipAddress,
      });
      throw new BadRequestException({
        code: 'CHALLENGE_EXPIRED',
        message: 'Check-in challenge has expired. Please refresh and try again.',
      });
    }

    this.assertEntitiesActive(
      challenge.cafe.tenant,
      challenge.cafe,
      challenge.branch,
    );

    const allowedRadiusMeters =
      challenge.branch.checkinRadiusMeters ?? this.getDefaultRadiusMeters();
    const maxAccuracyMeters =
      challenge.branch.checkinMaxAccuracyMeters ??
      this.getDefaultMaxAccuracyMeters();
    const maxLocationAgeSeconds =
      challenge.branch.checkinMaxLocationAgeSeconds ??
      this.getDefaultMaxLocationAgeSeconds();

    const gpsResult = validateGpsReading({
      latitude: dto.latitude,
      longitude: dto.longitude,
      accuracyMeters: dto.accuracyMeters,
      capturedAt: new Date(dto.capturedAt),
      now,
      branchLatitude:
        challenge.branch.latitude !== null
          ? Number(challenge.branch.latitude)
          : null,
      branchLongitude:
        challenge.branch.longitude !== null
          ? Number(challenge.branch.longitude)
          : null,
      allowedRadiusMeters,
      maxAccuracyMeters,
      maxLocationAgeSeconds,
    });

    if (!gpsResult.ok) {
      await this.auditService.log({
        tenantId: challenge.tenantId,
        actorId: session.customerId ?? undefined,
        actorRole: 'ANONYMOUS_CUSTOMER',
        action: 'CHECKIN_GPS_REJECTED',
        entityType: 'VisitChallenge',
        entityId: challenge.id,
        status: 'FAILURE',
        metadata: {
          reasonCode: gpsResult.code,
          distanceBucket: gpsResult.distanceBucket ?? null,
          branchId: challenge.branchId,
        },
        ipAddress,
      });
      throw new BadRequestException({
        code: gpsResult.code,
        message: gpsResult.message,
      });
    }

    // Anti-abuse: impossible travel detection across different branches
    if (session.customerId && challenge.branch.latitude && challenge.branch.longitude) {
      const fiveMinutesAgo = new Date(now.getTime() - 5 * 60 * 1000);
      const recentOtherBranchVisit = await this.prisma.customerVisit.findFirst({
        where: {
          customerId: session.customerId,
          status: VisitStatus.CONFIRMED,
          branchId: { not: challenge.branchId },
          confirmedAt: { gte: fiveMinutesAgo },
        },
        orderBy: { confirmedAt: 'desc' },
        include: {
          branch: { select: { id: true, latitude: true, longitude: true } },
        },
      });

      if (
        recentOtherBranchVisit?.branch.latitude !== null &&
        recentOtherBranchVisit?.branch.longitude !== null &&
        recentOtherBranchVisit
      ) {
        const interBranchDist = haversineDistanceMeters(
          Number(recentOtherBranchVisit.branch.latitude),
          Number(recentOtherBranchVisit.branch.longitude),
          Number(challenge.branch.latitude),
          Number(challenge.branch.longitude),
        );
        if (interBranchDist > 5_000) {
          await this.auditService.log({
            tenantId: challenge.tenantId,
            actorId: session.customerId,
            actorRole: 'ANONYMOUS_CUSTOMER',
            action: 'CHECKIN_RISK_IMPOSSIBLE_TRAVEL',
            entityType: 'VisitChallenge',
            entityId: challenge.id,
            status: 'FAILURE',
            metadata: {
              branchId: challenge.branchId,
              previousBranchId: recentOtherBranchVisit.branchId,
            },
            ipAddress,
          });
          throw new ForbiddenException({
            code: 'RISK_IMPOSSIBLE_TRAVEL',
            message:
              'Unusual location change detected. Please ask the cashier for check-in assistance.',
          });
        }
      }
    }

    return this.completeVerifiedVisit({
      sessionId: session.id,
      challengeId: challenge.id,
      visitPassId: null,
      confirmedByCashierId: null,
      tenantId: challenge.tenantId,
      cafeId: challenge.cafeId,
      branchId: challenge.branchId,
      source: VisitSource.GPS_SELF_CHECKIN,
      verificationMethod: VisitVerificationMethod.GPS,
      idempotencyKey: dto.idempotencyKey.trim(),
      requestHash,
      displayName: dto.displayName,
      auditMetadata: {
        distanceBucket: gpsResult.distanceBucket,
      },
      ipAddress,
    });
  }

  /**
   * Cashier Fallback Step 1: Customer generates a temporary single-use fallback QR code
   * bound to their active session and VisitChallenge.
   */
  async requestFallbackQr(
    rawSessionToken: string | undefined,
    dto: RequestFallbackQrDto,
    ipAddress?: string,
  ) {
    const session = await this.requireActiveSession(rawSessionToken);
    const now = new Date();

    const challenge = await this.prisma.visitChallenge.findUnique({
      where: { id: dto.challengeId },
    });

    if (!challenge || challenge.sessionId !== session.id) {
      throw new ForbiddenException({
        code: 'CHALLENGE_SESSION_MISMATCH',
        message: 'Check-in challenge not found for your session.',
      });
    }

    if (
      challenge.status !== VisitChallengeStatus.ACTIVE ||
      challenge.expiresAt <= now
    ) {
      throw new BadRequestException({
        code: 'CHALLENGE_EXPIRED',
        message: 'Check-in challenge has expired. Please refresh and try again.',
      });
    }

    if (dto.displayName?.trim() && !session.customerId) {
      await this.prisma.anonymousSession.update({
        where: { id: session.id },
        data: { pendingDisplayName: dto.displayName.trim() },
      });
    }

    const fallbackCode = `fb_${generateSecureToken(24)}`;
    const fallbackCodeHash = sha256(fallbackCode);
    const fallbackExpiresAt = new Date(
      Math.min(challenge.expiresAt.getTime(), now.getTime() + 120 * 1000),
    );

    await this.prisma.visitChallenge.update({
      where: { id: challenge.id },
      data: {
        fallbackCodeHash,
        fallbackExpiresAt,
      },
    });

    await this.auditService.log({
      tenantId: challenge.tenantId,
      actorId: session.customerId ?? undefined,
      actorRole: 'ANONYMOUS_CUSTOMER',
      action: 'FALLBACK_QR_GENERATED',
      entityType: 'VisitChallenge',
      entityId: challenge.id,
      metadata: {
        cafeId: challenge.cafeId,
        branchId: challenge.branchId,
        expiresAt: fallbackExpiresAt.toISOString(),
      },
      ipAddress,
    });

    return {
      challengeId: challenge.id,
      fallbackCode,
      expiresAt: fallbackExpiresAt,
    };
  }

  /**
   * Cashier Fallback Step 2: Authorized cashier scans the customer's temporary fallback QR
   * and confirms the visit, issuing a single-use Visit Pass bound to session, cafe, branch, and cashier.
   */
  async issueVisitPassForCashier(
    tenantId: string,
    cashier: AuthenticatedUser,
    staffRole: TenantRole | 'SUPER_ADMIN',
    staffBranchId: string | null | undefined,
    dto: IssueVisitPassDto,
    ipAddress?: string,
  ) {
    const now = new Date();
    const fallbackCodeHash = sha256(dto.fallbackCode.trim());

    const challenge = await this.prisma.visitChallenge.findUnique({
      where: { fallbackCodeHash },
      include: {
        session: {
          include: {
            customer: { select: { id: true, fullName: true } },
          },
        },
        branch: true,
        cafe: { include: { tenant: true } },
        visitPass: true,
      },
    });

    if (!challenge) {
      throw new BadRequestException({
        code: 'INVALID_FALLBACK_QR',
        message: 'Invalid or expired customer fallback QR code.',
      });
    }

    // Strict tenant isolation
    if (challenge.tenantId !== tenantId) {
      await this.auditService.log({
        tenantId,
        actorId: cashier.id,
        actorRole: String(staffRole),
        action: 'VISIT_PASS_CROSS_TENANT_DENIED',
        entityType: 'VisitChallenge',
        entityId: challenge.id,
        status: 'FAILURE',
        ipAddress,
      });
      throw new ForbiddenException(
        'Cashier is not authorized to issue a visit pass for this tenant',
      );
    }

    // Strict branch authorization (CASHIER / branch MANAGER cannot issue for another branch!)
    await this.staffAuth.assertBranchAccess(
      cashier,
      tenantId,
      staffRole,
      staffBranchId,
      challenge.branchId,
      { requireActive: true },
    );

    if (
      challenge.status !== VisitChallengeStatus.ACTIVE ||
      challenge.expiresAt <= now ||
      !challenge.fallbackExpiresAt ||
      challenge.fallbackExpiresAt <= now
    ) {
      throw new BadRequestException({
        code: 'CHALLENGE_EXPIRED',
        message: 'Customer check-in request has expired. Please ask them to refresh.',
      });
    }

    if (challenge.visitPass) {
      throw new ConflictException({
        code: 'PASS_ALREADY_ISSUED',
        message: 'A visit pass has already been issued for this check-in request.',
      });
    }

    // Enforce configurable cashier issuance limits & anomaly detection
    const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);
    const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    const [hourlyCount, dailyCount] = await Promise.all([
      this.prisma.visitPass.count({
        where: {
          tenantId,
          issuedByCashierId: cashier.id,
          createdAt: { gte: oneHourAgo },
        },
      }),
      this.prisma.visitPass.count({
        where: {
          tenantId,
          issuedByCashierId: cashier.id,
          createdAt: { gte: oneDayAgo },
        },
      }),
    ]);

    const hourlyLimit = this.getCashierHourlyLimit();
    const dailyLimit = this.getCashierDailyLimit();
    const anomalyThreshold = this.getCashierAnomalyHourlyThreshold();

    if (hourlyCount >= hourlyLimit || dailyCount >= dailyLimit) {
      await this.auditService.log({
        tenantId,
        actorId: cashier.id,
        actorRole: String(staffRole),
        action: 'CASHIER_PASS_LIMIT_EXCEEDED',
        entityType: 'User',
        entityId: cashier.id,
        status: 'FAILURE',
        metadata: {
          branchId: challenge.branchId,
          hourlyCount,
          dailyCount,
          hourlyLimit,
          dailyLimit,
        },
        ipAddress,
      });
      throw new ForbiddenException({
        code: 'CASHIER_ISSUANCE_LIMIT_EXCEEDED',
        message: 'Cashier visit pass issuance limit exceeded. Contact a manager.',
      });
    }

    if (hourlyCount + 1 >= anomalyThreshold) {
      await this.auditService.log({
        tenantId,
        actorId: cashier.id,
        actorRole: String(staffRole),
        action: 'CASHIER_PASS_ANOMALY_DETECTED',
        entityType: 'User',
        entityId: cashier.id,
        status: 'SUCCESS',
        metadata: {
          severity: 'WARNING',
          branchId: challenge.branchId,
          hourlyCount: hourlyCount + 1,
          anomalyThreshold,
        },
        ipAddress,
      });
    }

    const passToken = `vp_${generateSecureToken(24)}`;
    const tokenHash = sha256(passToken);
    const passTtlSeconds = this.getVisitPassTtlSeconds();
    const expiresAt = new Date(now.getTime() + passTtlSeconds * 1000);

    const pass = await this.prisma.visitPass.create({
      data: {
        tenantId,
        cafeId: challenge.cafeId,
        branchId: challenge.branchId,
        challengeId: challenge.id,
        sessionId: challenge.sessionId,
        customerId: challenge.session.customerId,
        issuedByCashierId: cashier.id,
        tokenHash,
        status: VisitPassStatus.ISSUED,
        expiresAt,
      },
    });

    await this.auditService.log({
      tenantId,
      actorId: cashier.id,
      actorRole: String(staffRole),
      action: 'VISIT_PASS_ISSUED',
      entityType: 'VisitPass',
      entityId: pass.id,
      metadata: {
        cafeId: challenge.cafeId,
        branchId: challenge.branchId,
        challengeId: challenge.id,
        sessionId: challenge.sessionId,
        expiresAt: expiresAt.toISOString(),
      },
      ipAddress,
    });

    return {
      passId: pass.id,
      passToken,
      expiresAt: pass.expiresAt,
      ttlSeconds: passTtlSeconds,
      branchId: pass.branchId,
      cafeId: pass.cafeId,
      customerDisplayName:
        challenge.session.customer?.fullName ??
        challenge.session.pendingDisplayName ??
        'Guest',
    };
  }

  /**
   * Allows the customer's browser to check whether a cashier has issued a Visit Pass
   * for their active fallback challenge.
   */
  async getFallbackStatus(
    rawSessionToken: string | undefined,
    challengeId: string,
  ) {
    const session = await this.requireActiveSession(rawSessionToken);
    const now = new Date();

    const challenge = await this.prisma.visitChallenge.findUnique({
      where: { id: challengeId },
      include: { visitPass: true },
    });

    if (!challenge || challenge.sessionId !== session.id) {
      throw new ForbiddenException({
        code: 'CHALLENGE_SESSION_MISMATCH',
        message: 'Challenge not found for your session.',
      });
    }

    if (challenge.visitPass) {
      const isExpired =
        challenge.visitPass.status === VisitPassStatus.ISSUED &&
        challenge.visitPass.expiresAt <= now;
      return {
        status: isExpired ? VisitPassStatus.EXPIRED : challenge.visitPass.status,
        passIssued: true,
        expiresAt: challenge.visitPass.expiresAt,
      };
    }

    if (challenge.expiresAt <= now || challenge.status !== VisitChallengeStatus.ACTIVE) {
      return {
        status: 'EXPIRED',
        passIssued: false,
        expiresAt: challenge.expiresAt,
      };
    }

    return {
      status: 'WAITING_FOR_CASHIER',
      passIssued: false,
      expiresAt: challenge.fallbackExpiresAt ?? challenge.expiresAt,
    };
  }

  /**
   * Cashier Fallback Step 3: Atomically consumes the single-use, session-bound Visit Pass
   * and awards points/visits via the existing loyalty engine.
   */
  async redeemVisitPass(
    rawSessionToken: string | undefined,
    dto: RedeemVisitPassDto,
    ipAddress?: string,
  ) {
    const session = await this.requireActiveSession(rawSessionToken);
    const now = new Date();

    if (!dto.passToken && !dto.challengeId) {
      throw new BadRequestException(
        'Either passToken or challengeId is required to redeem a visit pass',
      );
    }

    const pass = dto.passToken
      ? await this.prisma.visitPass.findUnique({
          where: { tokenHash: sha256(dto.passToken.trim()) },
          include: {
            branch: true,
            cafe: { include: { tenant: true } },
            challenge: true,
          },
        })
      : await this.prisma.visitPass.findUnique({
          where: { challengeId: dto.challengeId! },
          include: {
            branch: true,
            cafe: { include: { tenant: true } },
            challenge: true,
          },
        });

    if (!pass) {
      throw new BadRequestException({
        code: 'INVALID_VISIT_PASS',
        message: 'Invalid visit pass.',
      });
    }

    // Enforce strict session binding: pass cannot be transferred to another customer session
    if (pass.sessionId !== session.id) {
      await this.auditService.log({
        tenantId: pass.tenantId,
        actorId: session.customerId ?? undefined,
        actorRole: 'ANONYMOUS_CUSTOMER',
        action: 'VISIT_PASS_SESSION_MISMATCH',
        entityType: 'VisitPass',
        entityId: pass.id,
        status: 'FAILURE',
        metadata: { attemptingSessionId: session.id },
        ipAddress,
      });
      throw new ForbiddenException({
        code: 'PASS_SESSION_MISMATCH',
        message: 'This visit pass is bound to a different customer session.',
      });
    }

    const requestHash = sha256(
      JSON.stringify({
        method: 'CASHIER_FALLBACK',
        visitPassId: pass.id,
        branchId: pass.branchId,
      }),
    );

    if (pass.status === VisitPassStatus.CONSUMED) {
      const replay = await this.findIdempotentVisitReplay(
        pass.cafeId,
        dto.idempotencyKey,
        requestHash,
      );
      if (replay) {
        return {
          ...replay,
          idempotentReplay: true,
        };
      }
      throw new ConflictException({
        code: 'PASS_ALREADY_USED',
        message: 'This visit pass has already been redeemed.',
      });
    }

    if (pass.status !== VisitPassStatus.ISSUED) {
      throw new BadRequestException({
        code: 'INVALID_VISIT_PASS',
        message: 'This visit pass is no longer valid.',
      });
    }

    if (pass.expiresAt <= now) {
      await this.prisma.visitPass.updateMany({
        where: { id: pass.id, status: VisitPassStatus.ISSUED },
        data: { status: VisitPassStatus.EXPIRED },
      });
      await this.auditService.log({
        tenantId: pass.tenantId,
        actorId: session.customerId ?? undefined,
        actorRole: 'ANONYMOUS_CUSTOMER',
        action: 'VISIT_PASS_EXPIRED',
        entityType: 'VisitPass',
        entityId: pass.id,
        status: 'FAILURE',
        ipAddress,
      });
      throw new BadRequestException({
        code: 'PASS_EXPIRED',
        message: 'This visit pass has expired. Please ask the cashier again.',
      });
    }

    this.assertEntitiesActive(pass.cafe.tenant, pass.cafe, pass.branch);

    return this.completeVerifiedVisit({
      sessionId: session.id,
      challengeId: pass.challengeId,
      visitPassId: pass.id,
      confirmedByCashierId: pass.issuedByCashierId,
      tenantId: pass.tenantId,
      cafeId: pass.cafeId,
      branchId: pass.branchId,
      source: VisitSource.CASHIER_FALLBACK,
      verificationMethod: VisitVerificationMethod.CASHIER_FALLBACK,
      idempotencyKey: dto.idempotencyKey.trim(),
      requestHash,
      displayName: dto.displayName,
      auditMetadata: {
        issuedByCashierId: pass.issuedByCashierId,
      },
      ipAddress,
    });
  }

  /**
   * Atomically materializes anonymous customer (if pre-session), ensures cafe Membership,
   * locks Membership row (FOR UPDATE), consumes VisitChallenge & optional VisitPass,
   * records CustomerVisit + VisitEvent, and awards points/visits via the existing loyalty engine.
   */
  private async completeVerifiedVisit(params: {
    sessionId: string;
    challengeId: string;
    visitPassId: string | null;
    confirmedByCashierId: string | null;
    tenantId: string;
    cafeId: string;
    branchId: string;
    source: VisitSource;
    verificationMethod: VisitVerificationMethod;
    idempotencyKey: string;
    requestHash: string;
    displayName?: string;
    auditMetadata?: Record<string, unknown>;
    ipAddress?: string;
  }) {
    const now = new Date();
    const cooldownMinutes = this.getCooldownMinutes();

    const outcome = await runWithTxRetry(() =>
      this.prisma.$transaction(async (tx) => {
        // 1. Materialize anonymous User if still on pre-registration session
        const { customerId, displayName, newlyCreated } =
          await this.customerAuth.materializeCustomerForSessionTx(
            tx,
            params.sessionId,
            params.displayName,
          );

        // 2. Ensure Membership exists for (cafeId, customerId)
        let membership = await tx.membership.findUnique({
          where: {
            cafeId_customerId: {
              cafeId: params.cafeId,
              customerId,
            },
          },
        });

        if (!membership) {
          const membershipNumber = `MEM-${randomBytes(4).toString('hex').toUpperCase()}`;
          membership = await tx.membership.create({
            data: {
              tenantId: params.tenantId,
              cafeId: params.cafeId,
              branchId: params.branchId,
              customerId,
              membershipNumber,
            },
          });
        }

        // 3. Canonical per-(customer, cafe) row lock serializing concurrent check-ins, purchases & redemptions
        const lockedMemberships = await tx.$queryRaw<
          Array<{ id: string; status: string }>
        >`
          SELECT "id", "status" FROM "memberships" WHERE "id" = ${membership.id}::uuid FOR UPDATE
        `;

        if (
          lockedMemberships.length !== 1 ||
          lockedMemberships[0].status !== MembershipStatus.ACTIVE
        ) {
          throw new ForbiddenException(
            'Your membership at this cafe is not active',
          );
        }

        // 4. Cafe-scoped idempotency check inside lock
        const existingVisit = await tx.customerVisit.findUnique({
          where: {
            cafeId_idempotencyKey: {
              cafeId: params.cafeId,
              idempotencyKey: params.idempotencyKey,
            },
          },
          include: {
            cafe: { select: { id: true, name: true, publicCode: true } },
            branch: { select: { id: true, name: true, publicCode: true } },
          },
        });

        if (existingVisit) {
          if (
            existingVisit.requestHash &&
            existingVisit.requestHash !== params.requestHash
          ) {
            throw new ConflictException(
              'Idempotency key already used with different check-in parameters',
            );
          }
          return {
            visit: existingVisit,
            customerId,
            displayName,
            newlyCreatedCustomer: false,
            pointsAwarded: existingVisit.pointsAwarded,
            visitsAwarded: 0,
            newPointsBalance: null as number | null,
            idempotentReplay: true,
          };
        }

        // 5. Enforce visit cooldown per (customer, branch) inside lock
        if (cooldownMinutes > 0) {
          const cooldownSince = new Date(
            now.getTime() - cooldownMinutes * 60 * 1000,
          );
          const recentConfirmed = await tx.customerVisit.findFirst({
            where: {
              customerId,
              branchId: params.branchId,
              status: VisitStatus.CONFIRMED,
              confirmedAt: { gte: cooldownSince },
            },
            select: { id: true, confirmedAt: true },
          });

          if (recentConfirmed) {
            throw new ConflictException({
              code: 'DUPLICATE_VISIT_COOLDOWN',
              message: `You already checked in recently. Please wait ${cooldownMinutes} minutes before checking in again.`,
            });
          }
        }

        // 6. Atomically consume VisitPass (if Cashier Fallback)
        if (params.visitPassId) {
          const passConsumed = await tx.visitPass.updateMany({
            where: {
              id: params.visitPassId,
              sessionId: params.sessionId,
              status: VisitPassStatus.ISSUED,
              expiresAt: { gt: now },
            },
            data: {
              status: VisitPassStatus.CONSUMED,
              consumedAt: now,
              customerId,
            },
          });

          if (passConsumed.count !== 1) {
            throw new ConflictException({
              code: 'PASS_ALREADY_USED',
              message: 'Visit pass was already redeemed or expired.',
            });
          }
        }

        // 7. Atomically consume VisitChallenge
        const challengeConsumed = await tx.visitChallenge.updateMany({
          where: {
            id: params.challengeId,
            sessionId: params.sessionId,
            status: VisitChallengeStatus.ACTIVE,
            ...(params.visitPassId ? {} : { expiresAt: { gt: now } }),
          },
          data: {
            status: VisitChallengeStatus.CONSUMED,
            consumedAt: now,
            customerId,
          },
        });

        if (challengeConsumed.count !== 1) {
          throw new ConflictException({
            code: 'CHALLENGE_ALREADY_USED',
            message: 'Check-in challenge was already used or expired.',
          });
        }

        // 8. Load cafe's ACTIVE LoyaltyProgram inside transaction
        const activeProgram = await tx.loyaltyProgram.findFirst({
          where: {
            tenantId: params.tenantId,
            cafeId: params.cafeId,
            status: LoyaltyProgramStatus.ACTIVE,
          },
        });

        if (!activeProgram) {
          throw new BadRequestException({
            code: 'INACTIVE_LOYALTY_PROGRAM',
            message: 'This cafe does not currently have an active loyalty program.',
          });
        }

        // 9. Create confirmed CustomerVisit
        const visit = await tx.customerVisit.create({
          data: {
            tenantId: params.tenantId,
            cafeId: params.cafeId,
            branchId: params.branchId,
            customerId,
            membershipId: membership.id,
            status: VisitStatus.CONFIRMED,
            source: params.source,
            verificationMethod: params.verificationMethod,
            idempotencyKey: params.idempotencyKey,
            requestHash: params.requestHash,
            loyaltyProgramId: activeProgram.id,
            loyaltyProgramVersion: activeProgram.version,
            challengeId: params.challengeId,
            visitPassId: params.visitPassId,
            initiatedAt: now,
            expiresAt: now,
            confirmedAt: now,
            confirmedByCashierId: params.confirmedByCashierId,
          },
          include: {
            cafe: { select: { id: true, name: true, publicCode: true } },
            branch: { select: { id: true, name: true, publicCode: true } },
          },
        });

        await tx.visitEvent.create({
          data: {
            visitId: visit.id,
            tenantId: params.tenantId,
            actorId: params.confirmedByCashierId ?? customerId,
            eventType: VisitEventType.CONFIRMED,
            metadata: {
              verificationMethod: params.verificationMethod,
              challengeId: params.challengeId,
              visitPassId: params.visitPassId,
              ...params.auditMetadata,
            },
          },
        });

        // 10. Award loyalty points or qualifying visit atomically
        let pointsAwarded = 0;
        let visitsAwarded = 0;
        let newPointsBalance: number | null = null;

        if (activeProgram.type === LoyaltyProgramType.POINTS_BASED) {
          const config = validateProgramConfiguration(
            activeProgram.type,
            activeProgram.configuration,
          ) as PointsProgramConfig;
          const pointsEarned = config.pointsPerVisit ?? 10;
          const pointsExpiresAt = config.pointsExpiryDays
            ? new Date(
                now.getTime() + config.pointsExpiryDays * 24 * 60 * 60 * 1000,
              )
            : null;

          let account = await tx.loyaltyAccount.findUnique({
            where: {
              cafeId_customerId: {
                cafeId: params.cafeId,
                customerId,
              },
            },
          });

          let absorbedDeficit = 0;
          if (!account) {
            account = await tx.loyaltyAccount.create({
              data: {
                tenantId: params.tenantId,
                cafeId: params.cafeId,
                customerId,
                membershipId: membership.id,
                pointsBalance: pointsEarned,
                outstandingDeficit: 0,
                lifetimePoints: pointsEarned,
              },
            });
          } else {
            const previousBalance =
              await this.expirationService.settleExpiredBuckets(
                tx,
                account,
                now,
              );
            const currentDeficit = Math.max(
              account.outstandingDeficit,
              previousBalance < 0 ? Math.abs(previousBalance) : 0,
            );
            absorbedDeficit =
              currentDeficit > 0 ? Math.min(pointsEarned, currentDeficit) : 0;
            const nextOutstandingDeficit = Math.max(
              0,
              currentDeficit - absorbedDeficit,
            );

            account = await tx.loyaltyAccount.update({
              where: { id: account.id },
              data: {
                pointsBalance: { increment: pointsEarned },
                outstandingDeficit: nextOutstandingDeficit,
                lifetimePoints: { increment: pointsEarned },
              },
            });
          }

          pointsAwarded = pointsEarned;
          newPointsBalance = account.pointsBalance;
          const bucketRemaining = pointsEarned - absorbedDeficit;

          const earnTx = await tx.loyaltyTransaction.create({
            data: {
              tenantId: params.tenantId,
              cafeId: params.cafeId,
              customerId,
              loyaltyAccountId: account.id,
              visitId: visit.id,
              transactionType: LoyaltyTransactionType.EARN,
              points: pointsEarned,
              balanceAfter: account.pointsBalance,
              description: `Earned ${pointsEarned} points from verified visit`,
              metadata: {
                programId: activeProgram.id,
                programVersion: activeProgram.version,
                verificationMethod: params.verificationMethod,
                ...(absorbedDeficit > 0 ? { absorbedDeficit } : {}),
              },
              expiresAt: pointsExpiresAt,
            },
          });

          const createdBucket = await tx.loyaltyPointBucket.create({
            data: {
              tenantId: params.tenantId,
              cafeId: params.cafeId,
              customerId,
              loyaltyAccountId: account.id,
              earnTransactionId: earnTx.id,
              visitId: visit.id,
              initialPoints: pointsEarned,
              remainingPoints: bucketRemaining,
              absorbedDeficitPoints: absorbedDeficit,
              expiresAt: pointsExpiresAt,
            },
          });

          if (absorbedDeficit > 0) {
            await tx.loyaltyPointAllocation.create({
              data: {
                tenantId: params.tenantId,
                cafeId: params.cafeId,
                loyaltyAccountId: account.id,
                bucketId: createdBucket.id,
                loyaltyTransactionId: earnTx.id,
                allocationType: LoyaltyAllocationType.DEFICIT_ABSORB,
                points: absorbedDeficit,
              },
            });
          }

          await tx.customerVisit.update({
            where: { id: visit.id },
            data: { pointsAwarded },
          });
        } else if (activeProgram.type === LoyaltyProgramType.VISITS_BASED) {
          visitsAwarded = 1;
          const progress = await tx.customerLoyaltyProgress.upsert({
            where: {
              cafeId_customerId: {
                cafeId: params.cafeId,
                customerId,
              },
            },
            create: {
              tenantId: params.tenantId,
              cafeId: params.cafeId,
              customerId,
              membershipId: membership.id,
              qualifyingVisitsCount: 1,
              lifetimeQualifyingVisits: 1,
            },
            update: {
              qualifyingVisitsCount: { increment: 1 },
              lifetimeQualifyingVisits: { increment: 1 },
            },
          });

          await tx.loyaltyProgressEvent.create({
            data: {
              tenantId: params.tenantId,
              cafeId: params.cafeId,
              customerId,
              progressId: progress.id,
              visitId: visit.id,
              eventType: LoyaltyProgressEventType.VISIT_EARNED,
              visitsDelta: 1,
              visitsAfter: progress.qualifyingVisitsCount,
              spendingAfter: progress.qualifyingSpendingAmount,
              description: 'Earned 1 qualifying visit from verified check-in',
              metadata: {
                programId: activeProgram.id,
                programVersion: activeProgram.version,
                verificationMethod: params.verificationMethod,
              },
            },
          });
        }

        return {
          visit: { ...visit, pointsAwarded },
          customerId,
          displayName,
          newlyCreatedCustomer: newlyCreated,
          pointsAwarded,
          visitsAwarded,
          newPointsBalance,
          idempotentReplay: false,
        };
      }),
    );

    if (!outcome.idempotentReplay) {
      await this.auditService.log({
        tenantId: params.tenantId,
        actorId: outcome.customerId,
        actorRole: 'ANONYMOUS_CUSTOMER',
        action:
          params.verificationMethod === VisitVerificationMethod.GPS
            ? 'CHECKIN_GPS_COMPLETED'
            : 'CHECKIN_CASHIER_FALLBACK_COMPLETED',
        entityType: 'CustomerVisit',
        entityId: outcome.visit.id,
        metadata: {
          cafeId: params.cafeId,
          branchId: params.branchId,
          challengeId: params.challengeId,
          visitPassId: params.visitPassId,
          pointsAwarded: outcome.pointsAwarded,
          visitsAwarded: outcome.visitsAwarded,
          newlyCreatedCustomer: outcome.newlyCreatedCustomer,
          ...params.auditMetadata,
        },
        ipAddress: params.ipAddress,
      });
    }

    return {
      visit: {
        id: outcome.visit.id,
        status: outcome.visit.status,
        verificationMethod: outcome.visit.verificationMethod,
        confirmedAt: outcome.visit.confirmedAt,
        cafe: outcome.visit.cafe,
        branch: outcome.visit.branch,
        pointsAwarded: outcome.pointsAwarded,
        visitsAwarded: outcome.visitsAwarded,
      },
      customer: {
        displayName: outcome.displayName,
      },
      newPointsBalance: outcome.newPointsBalance,
      idempotentReplay: outcome.idempotentReplay,
    };
  }

  private async findIdempotentVisitReplay(
    cafeId: string,
    idempotencyKey: string,
    requestHash: string,
  ) {
    const existing = await this.prisma.customerVisit.findUnique({
      where: {
        cafeId_idempotencyKey: {
          cafeId,
          idempotencyKey: idempotencyKey.trim(),
        },
      },
      include: {
        cafe: { select: { id: true, name: true, publicCode: true } },
        branch: { select: { id: true, name: true, publicCode: true } },
        customer: { select: { fullName: true } },
      },
    });

    if (!existing) return null;
    if (existing.requestHash && existing.requestHash !== requestHash) {
      throw new ConflictException(
        'Idempotency key already used with different check-in parameters',
      );
    }

    return {
      visit: {
        id: existing.id,
        status: existing.status,
        verificationMethod: existing.verificationMethod,
        confirmedAt: existing.confirmedAt,
        cafe: existing.cafe,
        branch: existing.branch,
        pointsAwarded: existing.pointsAwarded,
        visitsAwarded: existing.pointsAwarded > 0 ? 0 : 1,
      },
      customer: {
        displayName: existing.customer.fullName,
      },
      newPointsBalance: null,
    };
  }

  private async requireActiveSession(rawSessionToken: string | undefined) {
    if (!rawSessionToken) {
      throw new UnauthorizedException(
        'Customer session cookie is required. Please initialize a session first.',
      );
    }
    const session =
      await this.customerAuth.findActiveSessionByRawToken(rawSessionToken);
    if (!session) {
      throw new UnauthorizedException('Customer session is invalid or expired');
    }
    return session;
  }

  private async resolveCafeAndBranchByPublicCodes(
    cafeCode: string,
    branchCode: string,
  ) {
    const cafe = await this.prisma.cafe.findFirst({
      where: { publicCode: cafeCode.trim(), deletedAt: null },
      include: { tenant: true },
    });

    if (!cafe) {
      throw new NotFoundException({
        code: 'CAFE_NOT_FOUND',
        message: 'Cafe QR code is invalid or no longer active.',
      });
    }

    const branch = await this.prisma.branch.findFirst({
      where: {
        publicCode: branchCode.trim(),
        cafeId: cafe.id,
        tenantId: cafe.tenantId,
        deletedAt: null,
      },
    });

    if (!branch) {
      throw new NotFoundException({
        code: 'BRANCH_NOT_FOUND',
        message: 'Branch QR code is invalid or does not belong to this cafe.',
      });
    }

    this.assertEntitiesActive(cafe.tenant, cafe, branch);

    const activeProgram = await this.prisma.loyaltyProgram.findFirst({
      where: {
        tenantId: cafe.tenantId,
        cafeId: cafe.id,
        status: LoyaltyProgramStatus.ACTIVE,
      },
    });

    return { tenant: cafe.tenant, cafe, branch, activeProgram };
  }

  private assertEntitiesActive(
    tenant: { deletedAt: Date | null; status: TenantStatus },
    cafe: { deletedAt: Date | null; status: CafeStatus },
    branch: { deletedAt: Date | null; status: BranchStatus },
  ) {
    if (
      tenant.deletedAt ||
      (tenant.status !== TenantStatus.ACTIVE &&
        tenant.status !== TenantStatus.TRIAL)
    ) {
      throw new ForbiddenException({
        code: 'TENANT_INACTIVE',
        message: 'This cafe account is currently inactive.',
      });
    }

    if (cafe.deletedAt || cafe.status !== CafeStatus.ACTIVE) {
      throw new ForbiddenException({
        code: 'CAFE_INACTIVE',
        message: 'This cafe is currently inactive.',
      });
    }

    if (branch.deletedAt || branch.status !== BranchStatus.ACTIVE) {
      throw new ForbiddenException({
        code: 'BRANCH_INACTIVE',
        message: 'This branch is currently inactive.',
      });
    }
  }

  private extractPointsPerVisit(
    program: { type: LoyaltyProgramType; configuration: Prisma.JsonValue } | null,
  ): number {
    if (!program || program.type !== LoyaltyProgramType.POINTS_BASED) {
      return 0;
    }
    const cfg = program.configuration as Record<string, unknown> | null;
    const raw = cfg?.pointsPerVisit;
    if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 1) {
      return raw;
    }
    return 10;
  }
}
