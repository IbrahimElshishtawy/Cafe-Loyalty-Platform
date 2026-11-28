import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  BranchStatus,
  LoyaltyProgressEventType,
  LoyaltyTransactionType,
  MembershipStatus,
  PlatformRole,
  Prisma,
  RewardStatus,
  RewardType,
  TenantRole,
} from '@prisma/client';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import {
  PaginationQueryDto,
  buildPaginatedResult,
} from '../../common/dto/pagination.dto';
import {
  fromMinorUnits,
  toMinorUnits,
  toPrismaDecimal,
} from '../../common/utilities/money.util';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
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
    private readonly qrService: QrService,
    private readonly auditService: AuditService,
  ) {}

  async createReward(
    tenantId: string,
    actorId: string,
    dto: CreateRewardDto,
  ) {
    const cafe = await this.prisma.cafe.findFirst({
      where: { id: dto.cafeId, tenantId, deletedAt: null },
      select: { id: true },
    });
    if (!cafe) {
      throw new NotFoundException('Cafe not found in this tenant');
    }

    if (dto.loyaltyProgramId) {
      const program = await this.prisma.loyaltyProgram.findFirst({
        where: { id: dto.loyaltyProgramId, cafeId: cafe.id, tenantId },
        select: { id: true },
      });
      if (!program) {
        throw new NotFoundException('Loyalty program not found for this cafe');
      }
    }

    const pointsRequired = dto.pointsRequired ?? 0;
    const requiredVisits = dto.requiredVisits ?? null;
    const requiredSpendingMinor = dto.requiredSpending
      ? toMinorUnits(dto.requiredSpending)
      : null;

    if (
      pointsRequired === 0 &&
      !requiredVisits &&
      (!requiredSpendingMinor || requiredSpendingMinor <= 0n)
    ) {
      throw new BadRequestException(
        'Reward must specify at least one positive requirement: pointsRequired, requiredVisits, or requiredSpending',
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
        validFrom: dto.validFrom ? new Date(dto.validFrom) : null,
        validUntil: dto.validUntil ? new Date(dto.validUntil) : null,
      },
    });

    await this.auditService.log({
      tenantId,
      actorId,
      action: 'REWARD_CREATED',
      entityType: 'Reward',
      entityId: reward.id,
      metadata: { cafeId: cafe.id, name: reward.name },
    });

    return reward;
  }

  async listCafeRewards(
    tenantId: string,
    cafeId: string,
    query: PaginationQueryDto,
  ) {
    const cafe = await this.prisma.cafe.findFirst({
      where: { id: cafeId, tenantId, deletedAt: null },
      select: { id: true },
    });
    if (!cafe) {
      throw new NotFoundException('Cafe not found in this tenant');
    }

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
    actorId: string,
    rewardId: string,
    dto: UpdateRewardDto,
  ) {
    const existing = await this.prisma.reward.findFirst({
      where: { id: rewardId, tenantId, deletedAt: null },
    });
    if (!existing) {
      throw new NotFoundException('Reward not found');
    }

    const updated = await this.prisma.reward.update({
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
              requiredSpending: toPrismaDecimal(
                toMinorUnits(dto.requiredSpending),
              ),
            }
          : {}),
        ...(dto.validFrom !== undefined
          ? { validFrom: new Date(dto.validFrom) }
          : {}),
        ...(dto.validUntil !== undefined
          ? { validUntil: new Date(dto.validUntil) }
          : {}),
      },
    });

    await this.auditService.log({
      tenantId,
      actorId,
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
        loyaltyAccount: true,
        loyaltyProgress: true,
      },
    });

    if (!membership || membership.status !== MembershipStatus.ACTIVE) {
      throw new ForbiddenException(
        'Active membership at this cafe is required to view available rewards',
      );
    }

    const now = new Date();
    const rewards = await this.prisma.reward.findMany({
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
      orderBy: [{ pointsRequired: 'asc' }, { createdAt: 'desc' }],
    });

    const currentPoints = membership.loyaltyAccount?.pointsBalance ?? 0;
    const currentVisits =
      membership.loyaltyProgress?.qualifyingVisitsCount ?? 0;
    const currentSpendingMinor = membership.loyaltyProgress
      ? toMinorUnits(membership.loyaltyProgress.qualifyingSpendingAmount)
      : 0n;

    return rewards.map((r) => {
      const meetsPoints =
        r.pointsRequired <= 0 || currentPoints >= r.pointsRequired;
      const meetsVisits =
        !r.requiredVisits || currentVisits >= r.requiredVisits;
      const meetsSpending =
        !r.requiredSpending ||
        currentSpendingMinor >= toMinorUnits(r.requiredSpending);

      return {
        ...r,
        isEligible: meetsPoints && meetsVisits && meetsSpending,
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
    const { branch, customerId, membership, reward } =
      await this.prepareRedemptionContext(
        tenantId,
        actor,
        staffRole,
        staffBranchId,
        dto,
      );

    const [account, progress, priorCount] = await Promise.all([
      this.prisma.loyaltyAccount.findUnique({
        where: { cafeId_customerId: { cafeId: branch.cafeId, customerId } },
      }),
      this.prisma.customerLoyaltyProgress.findUnique({
        where: { cafeId_customerId: { cafeId: branch.cafeId, customerId } },
      }),
      this.prisma.rewardRedemption.count({
        where: { tenantId, rewardId: reward.id, customerId },
      }),
    ]);

    const reasons: string[] = [];
    if (
      reward.maxRedemptionsPerCustomer &&
      priorCount >= reward.maxRedemptionsPerCustomer
    ) {
      reasons.push('Maximum redemptions per customer reached');
    }
    if (
      reward.pointsRequired > 0 &&
      (account?.pointsBalance ?? 0) < reward.pointsRequired
    ) {
      reasons.push('Insufficient points balance');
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
    // 1. Idempotency check
    const existingByIdempotency = await this.prisma.rewardRedemption.findUnique(
      {
        where: {
          tenantId_idempotencyKey: {
            tenantId,
            idempotencyKey: dto.idempotencyKey,
          },
        },
        include: { reward: { select: { id: true, name: true } } },
      },
    );
    if (existingByIdempotency) {
      return existingByIdempotency;
    }

    // 2. Validate branch, staff, customer, membership, and same-cafe reward
    const { branch, customerId, membership, reward } =
      await this.prepareRedemptionContext(
        tenantId,
        actor,
        staffRole,
        staffBranchId,
        dto,
      );

    // 3. Atomic redemption inside Prisma transaction with conditional updates
    try {
      const redemption = await this.prisma.$transaction(async (tx) => {
        if (reward.maxRedemptionsPerCustomer) {
          const count = await tx.rewardRedemption.count({
            where: { tenantId, rewardId: reward.id, customerId },
          });
          if (count >= reward.maxRedemptionsPerCustomer) {
            throw new BadRequestException(
              'Maximum redemptions per customer reached for this reward',
            );
          }
        }

        const spendingRequiredMinor = reward.requiredSpending
          ? toMinorUnits(reward.requiredSpending)
          : 0n;

        const created = await tx.rewardRedemption.create({
          data: {
            tenantId,
            cafeId: branch.cafeId,
            customerId,
            membershipId: membership.id,
            rewardId: reward.id,
            purchaseId: dto.purchaseId ?? null,
            branchId: branch.id,
            cashierId: actor.id,
            pointsSpent: reward.pointsRequired,
            visitsConsumed: reward.requiredVisits ?? 0,
            spendingConsumed: toPrismaDecimal(spendingRequiredMinor),
            idempotencyKey: dto.idempotencyKey,
          },
          include: {
            reward: { select: { id: true, name: true, rewardType: true } },
            branch: { select: { id: true, name: true } },
          },
        });

        // Points-based atomic deduction
        if (reward.pointsRequired > 0) {
          const updated = await tx.loyaltyAccount.updateMany({
            where: {
              cafeId: branch.cafeId,
              customerId,
              pointsBalance: { gte: reward.pointsRequired },
            },
            data: {
              pointsBalance: { decrement: reward.pointsRequired },
              lifetimeRedeemed: { increment: reward.pointsRequired },
            },
          });

          if (updated.count !== 1) {
            throw new BadRequestException(
              'Insufficient points balance to redeem this reward',
            );
          }

          const updatedAccount = await tx.loyaltyAccount.findUniqueOrThrow({
            where: { cafeId_customerId: { cafeId: branch.cafeId, customerId } },
          });

          await tx.loyaltyTransaction.create({
            data: {
              tenantId,
              cafeId: branch.cafeId,
              customerId,
              loyaltyAccountId: updatedAccount.id,
              rewardRedemptionId: created.id,
              transactionType: LoyaltyTransactionType.REDEEM,
              points: -reward.pointsRequired,
              balanceAfter: updatedAccount.pointsBalance,
              description: `Redeemed reward: ${reward.name}`,
              metadata: { rewardId: reward.id, branchId: branch.id },
            },
          });
        }

        // Visits-based atomic deduction
        if (reward.requiredVisits && reward.requiredVisits > 0) {
          const updated = await tx.customerLoyaltyProgress.updateMany({
            where: {
              cafeId: branch.cafeId,
              customerId,
              qualifyingVisitsCount: { gte: reward.requiredVisits },
            },
            data: {
              qualifyingVisitsCount: { decrement: reward.requiredVisits },
            },
          });

          if (updated.count !== 1) {
            throw new BadRequestException(
              'Insufficient qualifying visits to redeem this reward',
            );
          }

          const updatedProgress =
            await tx.customerLoyaltyProgress.findUniqueOrThrow({
              where: {
                cafeId_customerId: { cafeId: branch.cafeId, customerId },
              },
            });

          await tx.loyaltyProgressEvent.create({
            data: {
              tenantId,
              cafeId: branch.cafeId,
              customerId,
              progressId: updatedProgress.id,
              rewardRedemptionId: created.id,
              eventType: LoyaltyProgressEventType.VISIT_REDEEMED,
              visitsDelta: -reward.requiredVisits,
              spendingDelta: toPrismaDecimal(0n),
              visitsAfter: updatedProgress.qualifyingVisitsCount,
              spendingAfter: updatedProgress.qualifyingSpendingAmount,
              description: `Redeemed reward: ${reward.name}`,
              metadata: { rewardId: reward.id, branchId: branch.id },
            },
          });
        }

        // Spending-based atomic deduction
        if (spendingRequiredMinor > 0n) {
          const thresholdDecimal = toPrismaDecimal(spendingRequiredMinor);
          const updated = await tx.customerLoyaltyProgress.updateMany({
            where: {
              cafeId: branch.cafeId,
              customerId,
              qualifyingSpendingAmount: { gte: thresholdDecimal },
            },
            data: {
              qualifyingSpendingAmount: { decrement: thresholdDecimal },
            },
          });

          if (updated.count !== 1) {
            throw new BadRequestException(
              'Insufficient qualifying spending to redeem this reward',
            );
          }

          const updatedProgress =
            await tx.customerLoyaltyProgress.findUniqueOrThrow({
              where: {
                cafeId_customerId: { cafeId: branch.cafeId, customerId },
              },
            });

          await tx.loyaltyProgressEvent.create({
            data: {
              tenantId,
              cafeId: branch.cafeId,
              customerId,
              progressId: updatedProgress.id,
              rewardRedemptionId: created.id,
              eventType: LoyaltyProgressEventType.SPENDING_REDEEMED,
              visitsDelta: 0,
              spendingDelta: toPrismaDecimal(-spendingRequiredMinor),
              visitsAfter: updatedProgress.qualifyingVisitsCount,
              spendingAfter: updatedProgress.qualifyingSpendingAmount,
              description: `Redeemed reward: ${reward.name} (${fromMinorUnits(spendingRequiredMinor)})`,
              metadata: { rewardId: reward.id, branchId: branch.id },
            },
          });
        }

        return created;
      });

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
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const existing = await this.prisma.rewardRedemption.findUnique({
          where: {
            tenantId_idempotencyKey: {
              tenantId,
              idempotencyKey: dto.idempotencyKey,
            },
          },
        });
        if (existing) return existing;
      }
      throw error;
    }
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
    cafeId: string,
    query: PaginationQueryDto,
  ) {
    const cafe = await this.prisma.cafe.findFirst({
      where: { id: cafeId, tenantId, deletedAt: null },
      select: { id: true },
    });
    if (!cafe) {
      throw new NotFoundException('Cafe not found in this tenant');
    }

    const where = { tenantId, cafeId };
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
  ) {
    if (!dto.customerId && !dto.customerQrCode) {
      throw new BadRequestException(
        'Either customerId or customerQrCode is required',
      );
    }

    const branch = await this.prisma.branch.findFirst({
      where: { id: dto.branchId, tenantId, deletedAt: null },
      select: { id: true, cafeId: true, status: true },
    });
    if (!branch) {
      throw new NotFoundException('Branch not found in this tenant');
    }
    if (branch.status !== BranchStatus.ACTIVE) {
      throw new ForbiddenException('Branch is inactive');
    }

    if (
      actor.platformRole !== PlatformRole.SUPER_ADMIN &&
      staffRole === TenantRole.CASHIER &&
      staffBranchId &&
      staffBranchId !== branch.id
    ) {
      throw new ForbiddenException(
        'Cashier is not authorized to redeem rewards at this branch',
      );
    }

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

    return { branch, customerId: customerId!, membership, reward };
  }
}
