import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CafeStatus,
  LoyaltyProgramStatus,
  LoyaltyProgramType,
  LoyaltyProgressEventType,
  LoyaltyTransactionType,
  MembershipStatus,
  Prisma,
  PurchaseStatus,
  RedemptionStatus,
  RewardStatus,
  RewardType,
  TenantRole,
  TenantStatus,
} from '@prisma/client';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import {
  PaginationQueryDto,
  buildPaginatedResult,
} from '../../common/dto/pagination.dto';
import {
  StaffAuthorizationService,
  runWithTxRetry,
} from '../../common/services/staff-authorization.service';
import { sha256 } from '../../common/utilities/crypto.util';
import {
  fromMinorUnits,
  toMinorUnits,
  toPrismaDecimal,
} from '../../common/utilities/money.util';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { LoyaltyExpirationService } from '../loyalty/loyalty-expiration.service';
import {
  PointsProgramConfig,
  SpendingProgramConfig,
  VisitsProgramConfig,
  validateProgramConfiguration,
} from '../loyalty/loyalty-program.config';
import { QrService } from '../qr/qr.service';
import {
  CreateRewardDto,
  ListRedemptionsQueryDto,
  RedeemRewardDto,
  UpdateRewardDto,
  ValidateRedemptionDto,
} from './dto/reward.dto';

@Injectable()
export class RewardsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly staffAuth: StaffAuthorizationService,
    private readonly expirationService: LoyaltyExpirationService,
    private readonly qrService: QrService,
    private readonly auditService: AuditService,
  ) {}

  async createReward(
    tenantId: string,
    actor: AuthenticatedUser,
    staffRole: TenantRole | 'SUPER_ADMIN',
    staffBranchId: string | null | undefined,
    dto: CreateRewardDto,
  ) {
    const cafe = await this.staffAuth.assertCafeAccess(
      actor,
      tenantId,
      staffRole,
      staffBranchId,
      dto.cafeId,
      { requireActive: true },
    );

    const pointsRequired = dto.pointsRequired ?? 0;
    const requiredVisits = dto.requiredVisits ?? null;
    let requiredSpendingMinor: bigint | null = null;
    if (dto.requiredSpending !== undefined) {
      try {
        requiredSpendingMinor = toMinorUnits(dto.requiredSpending);
      } catch {
        throw new BadRequestException('Invalid requiredSpending decimal format');
      }
      if (requiredSpendingMinor <= 0n) {
        throw new BadRequestException('requiredSpending must be greater than 0');
      }
    }

    this.assertRewardThresholdsValid(
      pointsRequired,
      requiredVisits,
      requiredSpendingMinor,
    );

    const validFrom = dto.validFrom ? new Date(dto.validFrom) : null;
    const validUntil = dto.validUntil ? new Date(dto.validUntil) : null;
    if (validFrom && validUntil && validFrom > validUntil) {
      throw new BadRequestException('validFrom must be earlier than or equal to validUntil');
    }

    if (dto.loyaltyProgramId) {
      const program = await this.prisma.loyaltyProgram.findFirst({
        where: { id: dto.loyaltyProgramId, cafeId: cafe.id, tenantId },
        select: { id: true, type: true },
      });
      if (!program) {
        throw new NotFoundException('Loyalty program not found for this cafe');
      }
      this.assertRewardCompatibleWithProgram(
        program.type,
        pointsRequired,
        requiredVisits,
        requiredSpendingMinor,
      );
    }

    const reward = await this.prisma.reward.create({
      data: {
        tenantId,
        cafeId: cafe.id,
        loyaltyProgramId: dto.loyaltyProgramId ?? null,
        name: dto.name.trim(),
        description: dto.description?.trim() ?? null,
        rewardType: dto.rewardType ?? RewardType.FREE_ITEM,
        pointsRequired,
        requiredVisits,
        requiredSpending: requiredSpendingMinor
          ? toPrismaDecimal(requiredSpendingMinor)
          : null,
        maxRedemptionsPerCustomer: dto.maxRedemptionsPerCustomer ?? null,
        configuration: (dto.configuration ?? undefined) as
          | Prisma.InputJsonValue
          | undefined,
        validFrom,
        validUntil,
      },
    });

    await this.auditService.log({
      tenantId,
      actorId: actor.id,
      action: 'REWARD_CREATED',
      entityType: 'Reward',
      entityId: reward.id,
      metadata: { cafeId: cafe.id, name: reward.name },
    });

    return reward;
  }

  async listCafeRewards(
    tenantId: string,
    actor: AuthenticatedUser,
    staffRole: TenantRole | 'SUPER_ADMIN',
    staffBranchId: string | null | undefined,
    cafeId: string,
    query: PaginationQueryDto,
  ) {
    await this.staffAuth.assertCafeAccess(
      actor,
      tenantId,
      staffRole,
      staffBranchId,
      cafeId,
    );

    const where = { tenantId, cafeId, deletedAt: null };
    const [items, total] = await Promise.all([
      this.prisma.reward.findMany({
        where,
        skip: query.skip,
        take: query.limit,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.reward.count({ where }),
    ]);

    return buildPaginatedResult(items, total, query.page, query.limit);
  }

  async updateReward(
    tenantId: string,
    actor: AuthenticatedUser,
    staffRole: TenantRole | 'SUPER_ADMIN',
    staffBranchId: string | null | undefined,
    rewardId: string,
    dto: UpdateRewardDto,
  ) {
    const preCheck = await this.prisma.reward.findFirst({
      where: { id: rewardId, tenantId, deletedAt: null },
      select: { id: true, cafeId: true },
    });
    if (!preCheck) {
      throw new NotFoundException('Reward not found');
    }

    await this.staffAuth.assertCafeAccess(
      actor,
      tenantId,
      staffRole,
      staffBranchId,
      preCheck.cafeId,
      { requireActive: true },
    );

    const updated = await runWithTxRetry(() =>
      this.prisma.$transaction(async (tx) => {
        // Acquire exclusive row lock on reward BEFORE reading & validating state (V47-004 / AUD-010)
        await tx.$queryRaw`
          SELECT "id" FROM "rewards" WHERE "id" = ${preCheck.id}::uuid AND "tenant_id" = ${tenantId}::uuid FOR UPDATE
        `;

        const existing = await tx.reward.findFirst({
          where: { id: preCheck.id, tenantId, deletedAt: null },
          include: { loyaltyProgram: { select: { type: true } } },
        });
        if (!existing) {
          throw new NotFoundException('Reward not found');
        }

        const nextPoints =
          dto.pointsRequired !== undefined
            ? dto.pointsRequired
            : existing.pointsRequired;
        const nextVisits =
          dto.requiredVisits !== undefined
            ? dto.requiredVisits
            : existing.requiredVisits;

        let nextSpendingMinor: bigint | null = existing.requiredSpending
          ? toMinorUnits(existing.requiredSpending)
          : null;
        if (dto.requiredSpending !== undefined) {
          try {
            nextSpendingMinor = toMinorUnits(dto.requiredSpending);
          } catch {
            throw new BadRequestException(
              'Invalid requiredSpending decimal format',
            );
          }
          if (nextSpendingMinor <= 0n) {
            throw new BadRequestException(
              'requiredSpending must be greater than 0',
            );
          }
        }

        this.assertRewardThresholdsValid(
          nextPoints,
          nextVisits,
          nextSpendingMinor,
        );

        if (existing.loyaltyProgram) {
          this.assertRewardCompatibleWithProgram(
            existing.loyaltyProgram.type,
            nextPoints,
            nextVisits,
            nextSpendingMinor,
          );
        }

        const nextValidFrom =
          dto.validFrom !== undefined
            ? new Date(dto.validFrom)
            : existing.validFrom;
        const nextValidUntil =
          dto.validUntil !== undefined
            ? new Date(dto.validUntil)
            : existing.validUntil;
        if (nextValidFrom && nextValidUntil && nextValidFrom > nextValidUntil) {
          throw new BadRequestException(
            'validFrom must be earlier than or equal to validUntil',
          );
        }

        return tx.reward.update({
          where: { id: existing.id },
          data: {
            ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
            ...(dto.description !== undefined
              ? { description: dto.description.trim() }
              : {}),
            ...(dto.status !== undefined ? { status: dto.status } : {}),
            ...(dto.pointsRequired !== undefined
              ? { pointsRequired: dto.pointsRequired }
              : {}),
            ...(dto.requiredVisits !== undefined
              ? { requiredVisits: dto.requiredVisits }
              : {}),
            ...(dto.requiredSpending !== undefined
              ? {
                  requiredSpending: toPrismaDecimal(nextSpendingMinor!),
                }
              : {}),
            ...(dto.validFrom !== undefined ? { validFrom: nextValidFrom } : {}),
            ...(dto.validUntil !== undefined ? { validUntil: nextValidUntil } : {}),
          },
        });
      }),
    );

    await this.auditService.log({
      tenantId,
      actorId: actor.id,
      action: 'REWARD_UPDATED',
      entityType: 'Reward',
      entityId: updated.id,
      metadata: { status: updated.status },
    });

    return updated;
  }

  async listAvailableRewardsForCustomer(customerId: string, cafeId: string) {
    const membership = await this.prisma.membership.findUnique({
      where: { cafeId_customerId: { cafeId, customerId } },
      include: {
        cafe: {
          select: {
            id: true,
            status: true,
            deletedAt: true,
            tenant: { select: { id: true, status: true, deletedAt: true } },
          },
        },
        loyaltyAccount: true,
        loyaltyProgress: true,
      },
    });

    if (!membership || membership.status !== MembershipStatus.ACTIVE) {
      throw new ForbiddenException(
        'Active membership at this cafe is required to view available rewards',
      );
    }

    if (
      membership.cafe.deletedAt ||
      membership.cafe.status !== CafeStatus.ACTIVE ||
      membership.cafe.tenant.deletedAt ||
      (membership.cafe.tenant.status !== TenantStatus.ACTIVE &&
        membership.cafe.tenant.status !== TenantStatus.TRIAL)
    ) {
      throw new ForbiddenException('Cafe is currently inactive');
    }

    const now = new Date();
    const [rewards, currentPoints, activeCafeProgram, priorRedemptions] =
      await Promise.all([
        this.prisma.reward.findMany({
          where: {
            tenantId: membership.tenantId,
            cafeId,
            status: RewardStatus.ACTIVE,
            deletedAt: null,
            AND: [
              { OR: [{ validFrom: null }, { validFrom: { lte: now } }] },
              { OR: [{ validUntil: null }, { validUntil: { gte: now } }] },
            ],
          },
          include: {
            loyaltyProgram: {
              select: { id: true, status: true, type: true, configuration: true },
            },
          },
          orderBy: [{ pointsRequired: 'asc' }, { createdAt: 'desc' }],
        }),
        membership.loyaltyAccount
          ? this.expirationService.getEffectiveAvailablePoints(
              membership.loyaltyAccount.id,
              membership.loyaltyAccount.pointsBalance,
              now,
            )
          : Promise.resolve(0),
        this.prisma.loyaltyProgram.findFirst({
          where: {
            tenantId: membership.tenantId,
            cafeId,
            status: LoyaltyProgramStatus.ACTIVE,
          },
          select: { id: true, status: true, type: true, configuration: true },
        }),
        this.prisma.rewardRedemption.groupBy({
          by: ['rewardId'],
          where: {
            tenantId: membership.tenantId,
            cafeId,
            customerId,
            status: RedemptionStatus.COMPLETED,
          },
          _count: { _all: true },
        }),
      ]);

    const redemptionCountByReward = new Map<string, number>(
      priorRedemptions.map((row) => [row.rewardId, row._count._all]),
    );

    const currentVisits =
      membership.loyaltyProgress?.qualifyingVisitsCount ?? 0;
    const currentSpendingMinor = membership.loyaltyProgress
      ? toMinorUnits(membership.loyaltyProgress.qualifyingSpendingAmount)
      : 0n;

    return rewards.map((r) => {
      const { loyaltyProgram, ...rewardFields } = r;
      const effectiveProgram = r.loyaltyProgramId
        ? loyaltyProgram
        : activeCafeProgram;
      const programActive =
        Boolean(effectiveProgram) &&
        effectiveProgram!.status === LoyaltyProgramStatus.ACTIVE;

      let meetsMinRedeemPoints = true;
      if (
        programActive &&
        effectiveProgram!.type === LoyaltyProgramType.POINTS_BASED &&
        r.pointsRequired > 0
      ) {
        const cfg = validateProgramConfiguration(
          effectiveProgram!.type,
          effectiveProgram!.configuration,
        ) as PointsProgramConfig;
        if (cfg.minRedeemPoints > 0 && r.pointsRequired < cfg.minRedeemPoints) {
          meetsMinRedeemPoints = false;
        }
      }

      const priorCount = redemptionCountByReward.get(r.id) ?? 0;
      const withinMaxRedemptions =
        !r.maxRedemptionsPerCustomer ||
        priorCount < r.maxRedemptionsPerCustomer;

      const meetsPoints =
        r.pointsRequired <= 0 || currentPoints >= r.pointsRequired;
      const meetsVisits =
        !r.requiredVisits || currentVisits >= r.requiredVisits;
      const meetsSpending =
        !r.requiredSpending ||
        currentSpendingMinor >= toMinorUnits(r.requiredSpending);

      return {
        ...rewardFields,
        isEligible:
          programActive &&
          withinMaxRedemptions &&
          meetsMinRedeemPoints &&
          meetsPoints &&
          meetsVisits &&
          meetsSpending,
      };
    });
  }

  async validateRedemption(
    tenantId: string,
    actor: AuthenticatedUser,
    staffRole: TenantRole | 'SUPER_ADMIN',
    staffBranchId: string | null | undefined,
    dto: ValidateRedemptionDto,
  ) {
    const { branch, customerId, membership, reward, program } =
      await this.prepareRedemptionContext(
        tenantId,
        actor,
        staffRole,
        staffBranchId,
        dto,
      );

    const now = new Date();
    const [account, progress, priorCount] = await Promise.all([
      this.prisma.loyaltyAccount.findUnique({
        where: { cafeId_customerId: { cafeId: branch.cafeId, customerId } },
      }),
      this.prisma.customerLoyaltyProgress.findUnique({
        where: { cafeId_customerId: { cafeId: branch.cafeId, customerId } },
      }),
      this.prisma.rewardRedemption.count({
        where: {
          tenantId,
          cafeId: branch.cafeId,
          rewardId: reward.id,
          customerId,
          status: RedemptionStatus.COMPLETED,
        },
      }),
    ]);

    const availablePoints = account
      ? await this.expirationService.getEffectiveAvailablePoints(
          account.id,
          account.pointsBalance,
          now,
        )
      : 0;

    const reasons: string[] = [];
    if (
      reward.maxRedemptionsPerCustomer &&
      priorCount >= reward.maxRedemptionsPerCustomer
    ) {
      reasons.push('Maximum redemptions per customer reached');
    }

    if (
      program?.type === LoyaltyProgramType.POINTS_BASED &&
      reward.pointsRequired > 0
    ) {
      const cfg = validateProgramConfiguration(
        program.type,
        program.configuration,
      ) as PointsProgramConfig;
      if (
        cfg.minRedeemPoints > 0 &&
        reward.pointsRequired < cfg.minRedeemPoints
      ) {
        reasons.push(
          `Reward points (${reward.pointsRequired}) is below program minimum redemption threshold (${cfg.minRedeemPoints})`,
        );
      }
    }

    if (reward.pointsRequired > 0 && availablePoints < reward.pointsRequired) {
      reasons.push('Insufficient unexpired points balance');
    }
    if (
      reward.requiredVisits &&
      (progress?.qualifyingVisitsCount ?? 0) < reward.requiredVisits
    ) {
      reasons.push('Insufficient qualifying visits');
    }
    if (
      reward.requiredSpending &&
      toMinorUnits(progress?.qualifyingSpendingAmount ?? 0) <
        toMinorUnits(reward.requiredSpending)
    ) {
      reasons.push('Insufficient qualifying spending');
    }

    return {
      eligible: reasons.length === 0,
      reasons,
      membershipId: membership.id,
      availablePoints,
      reward: { id: reward.id, name: reward.name },
    };
  }

  async redeemReward(
    tenantId: string,
    actor: AuthenticatedUser,
    staffRole: TenantRole | 'SUPER_ADMIN',
    staffBranchId: string | null | undefined,
    dto: RedeemRewardDto,
  ) {
    // 1. Validate authorization, branch, customer, membership, reward & purchaseId FIRST (before idempotency!)
    const { branch, customerId, membership, reward, program } =
      await this.prepareRedemptionContext(
        tenantId,
        actor,
        staffRole,
        staffBranchId,
        dto,
        dto.purchaseId,
      );

    // 2. Cafe-scoped idempotency with payload fingerprinting
    const requestHash = sha256(
      JSON.stringify({
        branchId: branch.id,
        customerId,
        rewardId: reward.id,
        purchaseId: dto.purchaseId ?? null,
      }),
    );

    const existingByIdempotency = await this.prisma.rewardRedemption.findUnique(
      {
        where: {
          cafeId_idempotencyKey: {
            cafeId: branch.cafeId,
            idempotencyKey: dto.idempotencyKey,
          },
        },
        include: {
          reward: { select: { id: true, name: true, rewardType: true } },
          branch: { select: { id: true, name: true } },
        },
      },
    );
    if (existingByIdempotency) {
      if (
        existingByIdempotency.requestHash &&
        existingByIdempotency.requestHash !== requestHash
      ) {
        throw new ConflictException(
          'Idempotency key already used with different request parameters',
        );
      }
      return existingByIdempotency;
    }

    const now = new Date();

    // 3. Atomic redemption serialized by canonical lock order: memberships FOR UPDATE -> rewards FOR SHARE (AUD-010)
    const redemption = await runWithTxRetry(() =>
      this.prisma.$transaction(async (tx) => {
        // Canonical per-(customer, cafe) lock prevents concurrent races & deadlocks
        // Re-read membership status inside the lock to prevent suspended-membership TOCTOU (V47-004)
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
            'Customer does not have an active membership in this cafe',
          );
        }

        // Re-check idempotency inside lock
        const lockedReplay = await tx.rewardRedemption.findUnique({
          where: {
            cafeId_idempotencyKey: {
              cafeId: branch.cafeId,
              idempotencyKey: dto.idempotencyKey,
            },
          },
          include: {
            reward: { select: { id: true, name: true, rewardType: true } },
            branch: { select: { id: true, name: true } },
          },
        });
        if (lockedReplay) {
          if (
            lockedReplay.requestHash &&
            lockedReplay.requestHash !== requestHash
          ) {
            throw new ConflictException(
              'Idempotency key already used with different request parameters',
            );
          }
          return lockedReplay;
        }

        // Lock and re-read reward row inside transaction to prevent TOCTOU deactivation/price races (AUD-010)
        await tx.$queryRaw`
          SELECT "id" FROM "rewards"
          WHERE "id" = ${reward.id}::uuid
            AND "tenant_id" = ${tenantId}::uuid
            AND "cafe_id" = ${branch.cafeId}::uuid
          FOR SHARE
        `;

        const txReward = await tx.reward.findFirst({
          where: {
            id: reward.id,
            tenantId,
            cafeId: branch.cafeId,
            deletedAt: null,
          },
        });
        if (!txReward) {
          throw new NotFoundException('Reward not found for this cafe');
        }
        if (txReward.status !== RewardStatus.ACTIVE) {
          throw new BadRequestException('Reward is not active');
        }
        const txNow = new Date();
        if (txReward.validFrom && txReward.validFrom > txNow) {
          throw new BadRequestException('Reward is not yet valid');
        }
        if (txReward.validUntil && txReward.validUntil < txNow) {
          throw new BadRequestException('Reward has expired');
        }

        const txProgram = txReward.loyaltyProgramId
          ? await tx.loyaltyProgram.findFirst({
              where: {
                id: txReward.loyaltyProgramId,
                tenantId,
                cafeId: branch.cafeId,
              },
            })
          : await tx.loyaltyProgram.findFirst({
              where: {
                tenantId,
                cafeId: branch.cafeId,
                status: LoyaltyProgramStatus.ACTIVE,
              },
            });

        if (!txProgram || txProgram.status !== LoyaltyProgramStatus.ACTIVE) {
          throw new BadRequestException(
            'Loyalty program for this reward is missing, inactive, or archived',
          );
        }

        // Safe maxRedemptionsPerCustomer check under lock
        if (txReward.maxRedemptionsPerCustomer) {
          const count = await tx.rewardRedemption.count({
            where: {
              tenantId,
              cafeId: branch.cafeId,
              rewardId: txReward.id,
              customerId,
              status: RedemptionStatus.COMPLETED,
            },
          });
          if (count >= txReward.maxRedemptionsPerCustomer) {
            throw new BadRequestException(
              'Maximum redemptions per customer reached for this reward',
            );
          }
        }

        // Enforce program-level points redemption policies (minRedeemPoints, maxRedeemPointsPerPurchase)
        let visitsResetPolicy: 'RESET_ON_REDEEM' | 'CONTINUOUS' =
          'RESET_ON_REDEEM';
        let spendingResetPolicy: 'DEDUCT_THRESHOLD' | 'CUMULATIVE' =
          'DEDUCT_THRESHOLD';

        if (txProgram) {
          if (
            txProgram.type === LoyaltyProgramType.POINTS_BASED &&
            txReward.pointsRequired > 0
          ) {
            const cfg = validateProgramConfiguration(
              txProgram.type,
              txProgram.configuration,
            ) as PointsProgramConfig;

            if (
              cfg.minRedeemPoints > 0 &&
              txReward.pointsRequired < cfg.minRedeemPoints
            ) {
              throw new BadRequestException(
                `Reward requires ${txReward.pointsRequired} points, which is below program minimum (${cfg.minRedeemPoints})`,
              );
            }

            if (cfg.maxRedeemPointsPerPurchase && dto.purchaseId) {
              const redeemedForPurchase =
                await tx.rewardRedemption.aggregate({
                  where: {
                    cafeId: branch.cafeId,
                    purchaseId: dto.purchaseId,
                    status: RedemptionStatus.COMPLETED,
                  },
                  _sum: { pointsSpent: true },
                });
              const alreadySpent = redeemedForPurchase._sum.pointsSpent ?? 0;
              if (
                alreadySpent + txReward.pointsRequired >
                cfg.maxRedeemPointsPerPurchase
              ) {
                throw new BadRequestException(
                  `Exceeds maximum redeemable points per purchase (${cfg.maxRedeemPointsPerPurchase})`,
                );
              }
            }
          } else if (txProgram.type === LoyaltyProgramType.VISITS_BASED) {
            const cfg = validateProgramConfiguration(
              txProgram.type,
              txProgram.configuration,
            ) as VisitsProgramConfig;
            visitsResetPolicy = cfg.resetPolicy;
          } else if (txProgram.type === LoyaltyProgramType.SPENDING_BASED) {
            const cfg = validateProgramConfiguration(
              txProgram.type,
              txProgram.configuration,
            ) as SpendingProgramConfig;
            spendingResetPolicy = cfg.resetPolicy;
          }
        }

        const spendingRequiredMinor = txReward.requiredSpending
          ? toMinorUnits(txReward.requiredSpending)
          : 0n;
        const visitsConsumed =
          txReward.requiredVisits && visitsResetPolicy === 'RESET_ON_REDEEM'
            ? txReward.requiredVisits
            : 0;
        const spendingConsumedMinor =
          spendingRequiredMinor > 0n &&
          spendingResetPolicy === 'DEDUCT_THRESHOLD'
            ? spendingRequiredMinor
            : 0n;

        const created = await tx.rewardRedemption.create({
          data: {
            tenantId,
            cafeId: branch.cafeId,
            customerId,
            membershipId: membership.id,
            rewardId: txReward.id,
            purchaseId: dto.purchaseId ?? null,
            branchId: branch.id,
            cashierId: actor.id,
            pointsSpent: txReward.pointsRequired,
            visitsConsumed,
            spendingConsumed: toPrismaDecimal(spendingConsumedMinor),
            idempotencyKey: dto.idempotencyKey,
            requestHash,
          },
          include: {
            reward: { select: { id: true, name: true, rewardType: true } },
            branch: { select: { id: true, name: true } },
          },
        });

        // Points-based atomic FIFO settlement + deduction
        if (txReward.pointsRequired > 0) {
          const account = await tx.loyaltyAccount.findUnique({
            where: {
              cafeId_customerId: { cafeId: branch.cafeId, customerId },
            },
          });
          if (!account) {
            throw new BadRequestException(
              'Insufficient points balance to redeem this reward',
            );
          }

          const settledBalance =
            await this.expirationService.settleExpiredBuckets(tx, account, txNow);

          if (settledBalance < txReward.pointsRequired) {
            throw new BadRequestException(
              'Insufficient unexpired points balance to redeem this reward',
            );
          }

          const updatedAccount = await tx.loyaltyAccount.update({
            where: { id: account.id },
            data: {
              pointsBalance: { decrement: txReward.pointsRequired },
              lifetimeRedeemed: { increment: txReward.pointsRequired },
            },
          });

          const redeemTx = await tx.loyaltyTransaction.create({
            data: {
              tenantId,
              cafeId: branch.cafeId,
              customerId,
              loyaltyAccountId: updatedAccount.id,
              rewardRedemptionId: created.id,
              transactionType: LoyaltyTransactionType.REDEEM,
              points: -txReward.pointsRequired,
              balanceAfter: updatedAccount.pointsBalance,
              description: `Redeemed reward: ${txReward.name}`,
              metadata: {
                rewardId: txReward.id,
                branchId: branch.id,
              },
            },
          });

          const consumedBuckets =
            await this.expirationService.consumeBucketsFifo(tx, {
              tenantId,
              cafeId: branch.cafeId,
              loyaltyAccountId: account.id,
              loyaltyTransactionId: redeemTx.id,
              pointsToConsume: txReward.pointsRequired,
              now: txNow,
            });

          await tx.loyaltyTransaction.update({
            where: { id: redeemTx.id },
            data: {
              metadata: {
                rewardId: txReward.id,
                branchId: branch.id,
                consumedBuckets,
              },
            },
          });
        }

        // Visits-based atomic deduction (respecting resetPolicy)
        if (txReward.requiredVisits && txReward.requiredVisits > 0) {
          const progress = await tx.customerLoyaltyProgress.findUnique({
            where: {
              cafeId_customerId: { cafeId: branch.cafeId, customerId },
            },
          });
          if (
            !progress ||
            progress.qualifyingVisitsCount < txReward.requiredVisits
          ) {
            throw new BadRequestException(
              'Insufficient qualifying visits to redeem this reward',
            );
          }

          const updatedProgress =
            visitsResetPolicy === 'RESET_ON_REDEEM'
              ? await tx.customerLoyaltyProgress.update({
                  where: { id: progress.id },
                  data: {
                    qualifyingVisitsCount: {
                      decrement: txReward.requiredVisits,
                    },
                  },
                })
              : progress;

          await tx.loyaltyProgressEvent.create({
            data: {
              tenantId,
              cafeId: branch.cafeId,
              customerId,
              progressId: updatedProgress.id,
              rewardRedemptionId: created.id,
              eventType: LoyaltyProgressEventType.VISIT_REDEEMED,
              visitsDelta:
                visitsResetPolicy === 'RESET_ON_REDEEM'
                  ? -txReward.requiredVisits
                  : 0,
              spendingDelta: toPrismaDecimal(0n),
              visitsAfter: updatedProgress.qualifyingVisitsCount,
              spendingAfter: updatedProgress.qualifyingSpendingAmount,
              description: `Redeemed reward: ${txReward.name}`,
              metadata: {
                rewardId: txReward.id,
                branchId: branch.id,
                resetPolicy: visitsResetPolicy,
              },
            },
          });
        }

        // Spending-based atomic deduction (respecting resetPolicy)
        if (spendingRequiredMinor > 0n) {
          const progress = await tx.customerLoyaltyProgress.findUnique({
            where: {
              cafeId_customerId: { cafeId: branch.cafeId, customerId },
            },
          });
          if (
            !progress ||
            toMinorUnits(progress.qualifyingSpendingAmount) <
              spendingRequiredMinor
          ) {
            throw new BadRequestException(
              'Insufficient qualifying spending to redeem this reward',
            );
          }

          const thresholdDecimal = toPrismaDecimal(spendingRequiredMinor);
          const updatedProgress =
            spendingResetPolicy === 'DEDUCT_THRESHOLD'
              ? await tx.customerLoyaltyProgress.update({
                  where: { id: progress.id },
                  data: {
                    qualifyingSpendingAmount: { decrement: thresholdDecimal },
                  },
                })
              : progress;

          await tx.loyaltyProgressEvent.create({
            data: {
              tenantId,
              cafeId: branch.cafeId,
              customerId,
              progressId: updatedProgress.id,
              rewardRedemptionId: created.id,
              eventType: LoyaltyProgressEventType.SPENDING_REDEEMED,
              visitsDelta: 0,
              spendingDelta:
                spendingResetPolicy === 'DEDUCT_THRESHOLD'
                  ? toPrismaDecimal(-spendingRequiredMinor)
                  : toPrismaDecimal(0n),
              visitsAfter: updatedProgress.qualifyingVisitsCount,
              spendingAfter: updatedProgress.qualifyingSpendingAmount,
              description: `Redeemed reward: ${txReward.name} (${fromMinorUnits(spendingRequiredMinor)})`,
              metadata: {
                rewardId: txReward.id,
                branchId: branch.id,
                resetPolicy: spendingResetPolicy,
              },
            },
          });
        }

        return created;
      }),
    );

    await this.auditService.log({
      tenantId,
      actorId: actor.id,
      action: 'REWARD_REDEEMED',
      entityType: 'RewardRedemption',
      entityId: redemption.id,
      metadata: {
        cafeId: branch.cafeId,
        branchId: branch.id,
        customerId,
        rewardId: reward.id,
      },
    });

    return redemption;
  }

  async listMyRedemptions(customerId: string, query: ListRedemptionsQueryDto) {
    const where: Prisma.RewardRedemptionWhereInput = {
      customerId,
      ...(query.cafeId ? { cafeId: query.cafeId } : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.rewardRedemption.findMany({
        where,
        skip: query.skip,
        take: query.limit,
        orderBy: { redeemedAt: 'desc' },
        include: {
          cafe: { select: { id: true, name: true } },
          branch: { select: { id: true, name: true } },
          reward: { select: { id: true, name: true, rewardType: true } },
        },
      }),
      this.prisma.rewardRedemption.count({ where }),
    ]);

    return buildPaginatedResult(items, total, query.page, query.limit);
  }

  async listCafeRedemptions(
    tenantId: string,
    actor: AuthenticatedUser,
    staffRole: TenantRole | 'SUPER_ADMIN',
    staffBranchId: string | null | undefined,
    cafeId: string,
    query: PaginationQueryDto,
  ) {
    await this.staffAuth.assertCafeAccess(
      actor,
      tenantId,
      staffRole,
      staffBranchId,
      cafeId,
    );

    const effectiveBranchId =
      staffRole === TenantRole.CASHIER ||
      (staffRole === TenantRole.MANAGER && staffBranchId)
        ? staffBranchId!
        : undefined;

    const where: Prisma.RewardRedemptionWhereInput = {
      tenantId,
      cafeId,
      ...(effectiveBranchId ? { branchId: effectiveBranchId } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.rewardRedemption.findMany({
        where,
        skip: query.skip,
        take: query.limit,
        orderBy: { redeemedAt: 'desc' },
        include: {
          customer: { select: { id: true, fullName: true } },
          branch: { select: { id: true, name: true } },
          reward: { select: { id: true, name: true, rewardType: true } },
        },
      }),
      this.prisma.rewardRedemption.count({ where }),
    ]);

    return buildPaginatedResult(items, total, query.page, query.limit);
  }

  private async prepareRedemptionContext(
    tenantId: string,
    actor: AuthenticatedUser,
    staffRole: TenantRole | 'SUPER_ADMIN',
    staffBranchId: string | null | undefined,
    dto: ValidateRedemptionDto,
    purchaseId?: string,
  ) {
    if (!dto.customerId && !dto.customerQrCode) {
      throw new BadRequestException(
        'Either customerId or customerQrCode is required',
      );
    }

    const branch = await this.staffAuth.assertBranchAccess(
      actor,
      tenantId,
      staffRole,
      staffBranchId,
      dto.branchId,
    );

    let customerId = dto.customerId;
    if (dto.customerQrCode) {
      const customer = await this.qrService.resolveCustomerByQrOrThrow(
        dto.customerQrCode,
      );
      customerId = customer.id;
    }

    const membership = await this.prisma.membership.findUnique({
      where: {
        cafeId_customerId: { cafeId: branch.cafeId, customerId: customerId! },
      },
    });
    if (!membership || membership.status !== MembershipStatus.ACTIVE) {
      throw new ForbiddenException(
        'Customer does not have an active membership in this cafe',
      );
    }

    // Strict purchaseId ownership validation (prevents cross-cafe/cross-tenant FK injection)
    if (purchaseId) {
      const purchase = await this.prisma.purchase.findFirst({
        where: {
          id: purchaseId,
          tenantId,
          cafeId: branch.cafeId,
          customerId: customerId!,
          status: PurchaseStatus.COMPLETED,
        },
        select: { id: true },
      });
      if (!purchase) {
        throw new NotFoundException(
          'Purchase not found for this customer and cafe',
        );
      }
    }

    // Strict cafe & tenant isolation: reward MUST belong to the exact same cafeId & tenantId
    const reward = await this.prisma.reward.findFirst({
      where: {
        id: dto.rewardId,
        tenantId,
        cafeId: branch.cafeId,
        deletedAt: null,
      },
    });
    if (!reward) {
      throw new NotFoundException(
        'Reward not found for this cafe (cross-cafe redemption is not permitted)',
      );
    }

    if (reward.status !== RewardStatus.ACTIVE) {
      throw new BadRequestException('Reward is not active');
    }

    const now = new Date();
    if (reward.validFrom && reward.validFrom > now) {
      throw new BadRequestException('Reward is not yet valid');
    }
    if (reward.validUntil && reward.validUntil < now) {
      throw new BadRequestException('Reward has expired');
    }

    const program = reward.loyaltyProgramId
      ? await this.prisma.loyaltyProgram.findFirst({
          where: { id: reward.loyaltyProgramId, tenantId, cafeId: branch.cafeId },
        })
      : await this.prisma.loyaltyProgram.findFirst({
          where: {
            tenantId,
            cafeId: branch.cafeId,
            status: LoyaltyProgramStatus.ACTIVE,
          },
        });

    if (!program || program.status !== LoyaltyProgramStatus.ACTIVE) {
      throw new BadRequestException(
        'Loyalty program for this reward is missing, inactive, or archived',
      );
    }

    return { branch, customerId: customerId!, membership, reward, program };
  }

  private assertRewardThresholdsValid(
    pointsRequired: number,
    requiredVisits: number | null,
    requiredSpendingMinor: bigint | null,
  ): void {
    if (
      pointsRequired <= 0 &&
      (!requiredVisits || requiredVisits <= 0) &&
      (!requiredSpendingMinor || requiredSpendingMinor <= 0n)
    ) {
      throw new BadRequestException(
        'Reward must specify at least one positive requirement: pointsRequired, requiredVisits, or requiredSpending',
      );
    }
  }

  private assertRewardCompatibleWithProgram(
    programType: LoyaltyProgramType,
    pointsRequired: number,
    requiredVisits: number | null,
    requiredSpendingMinor: bigint | null,
  ): void {
    if (programType === LoyaltyProgramType.POINTS_BASED && pointsRequired <= 0) {
      throw new BadRequestException(
        'Rewards linked to a POINTS_BASED program must specify pointsRequired > 0',
      );
    }
    if (
      programType === LoyaltyProgramType.VISITS_BASED &&
      (!requiredVisits || requiredVisits <= 0)
    ) {
      throw new BadRequestException(
        'Rewards linked to a VISITS_BASED program must specify requiredVisits > 0',
      );
    }
    if (
      programType === LoyaltyProgramType.SPENDING_BASED &&
      (!requiredSpendingMinor || requiredSpendingMinor <= 0n)
    ) {
      throw new BadRequestException(
        'Rewards linked to a SPENDING_BASED program must specify requiredSpending > 0',
      );
    }
  }
}
