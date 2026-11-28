import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  BranchStatus,
  CafeStatus,
  LoyaltyProgramStatus,
  LoyaltyProgramType,
  LoyaltyProgressEventType,
  LoyaltyTransactionType,
  MembershipStatus,
  PlatformRole,
  Prisma,
  PurchaseStatus,
  TenantMemberStatus,
  TenantRole,
} from '@prisma/client';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { buildPaginatedResult } from '../../common/dto/pagination.dto';
import {
  fromMinorUnits,
  toMinorUnits,
  toPrismaDecimal,
} from '../../common/utilities/money.util';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import {
  LoyaltyCalculationResult,
  LoyaltyEngineService,
} from '../loyalty/loyalty-engine.service';
import { QrService } from '../qr/qr.service';
import {
  CreatePurchaseDto,
  ListPurchasesQueryDto,
  RefundPurchaseDto,
} from './dto/purchase.dto';

@Injectable()
export class PurchasesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly qrService: QrService,
    private readonly loyaltyEngine: LoyaltyEngineService,
    private readonly auditService: AuditService,
  ) {}

  async createPurchase(
    tenantId: string,
    cashier: AuthenticatedUser,
    staffRole: TenantRole | 'SUPER_ADMIN',
    staffBranchId: string | null | undefined,
    dto: CreatePurchaseDto,
  ) {
    if (!dto.customerId && !dto.customerQrCode) {
      throw new BadRequestException(
        'Either customerId or customerQrCode is required',
      );
    }

    // 1. Validate decimal-safe monetary amounts
    let grossMinor: bigint;
    let discountMinor: bigint;
    try {
      grossMinor = toMinorUnits(dto.grossAmount);
      discountMinor = toMinorUnits(dto.discountAmount ?? '0.00');
    } catch {
      throw new BadRequestException('Invalid monetary amount format');
    }

    if (grossMinor <= 0n) {
      throw new BadRequestException('grossAmount must be greater than 0');
    }
    if (discountMinor < 0n) {
      throw new BadRequestException('discountAmount cannot be negative');
    }
    if (discountMinor > grossMinor) {
      throw new BadRequestException(
        'discountAmount cannot exceed grossAmount',
      );
    }
    const netEligibleMinor = grossMinor - discountMinor;

    // 2. Idempotency fast-path check
    const existing = await this.prisma.purchase.findUnique({
      where: {
        tenantId_idempotencyKey: {
          tenantId,
          idempotencyKey: dto.idempotencyKey,
        },
      },
      include: {
        branch: { select: { id: true, name: true } },
        cafe: { select: { id: true, name: true } },
      },
    });
    if (existing) {
      return {
        purchase: existing,
        idempotentReplay: true,
      };
    }

    // 3. Validate branch & cafe ownership and status
    const branch = await this.prisma.branch.findFirst({
      where: { id: dto.branchId, tenantId, deletedAt: null },
      include: { cafe: true },
    });
    if (!branch) {
      throw new NotFoundException('Branch not found in this tenant');
    }
    if (
      branch.status !== BranchStatus.ACTIVE ||
      branch.cafe.deletedAt ||
      branch.cafe.status !== CafeStatus.ACTIVE
    ) {
      throw new ForbiddenException('Branch or cafe is currently inactive');
    }

    // 4. Enforce branch authorization for cashiers
    if (
      cashier.platformRole !== PlatformRole.SUPER_ADMIN &&
      staffRole === TenantRole.CASHIER &&
      staffBranchId &&
      staffBranchId !== branch.id
    ) {
      throw new ForbiddenException(
        'Cashier is not authorized to record purchases at this branch',
      );
    }

    // 5. Resolve customer & verify active cafe membership
    let customerId = dto.customerId;
    if (dto.customerQrCode) {
      const customer = await this.qrService.resolveCustomerByQrOrThrow(
        dto.customerQrCode,
      );
      customerId = customer.id;
    }

    const membership = await this.prisma.membership.findUnique({
      where: {
        cafeId_customerId: {
          cafeId: branch.cafeId,
          customerId: customerId!,
        },
      },
    });
    if (!membership || membership.status !== MembershipStatus.ACTIVE) {
      throw new ForbiddenException(
        'Customer does not have an active membership in this cafe',
      );
    }

    // 6. Load cafe's independent ACTIVE loyalty program & calculate earning
    const activeProgram = await this.prisma.loyaltyProgram.findFirst({
      where: {
        tenantId,
        cafeId: branch.cafeId,
        status: LoyaltyProgramStatus.ACTIVE,
      },
    });

    const now = new Date();
    let calc: LoyaltyCalculationResult | null = null;
    if (activeProgram) {
      calc = this.loyaltyEngine.calculateForPurchase(activeProgram, {
        netEligibleMinor,
        now,
      });
    }

    const currency = (dto.currency ?? 'EGP').trim().toUpperCase();

    // 7. Atomic DB transaction: purchase + wallet/progress + append-only ledger
    try {
      const result = await this.prisma.$transaction(async (tx) => {
        const purchase = await tx.purchase.create({
          data: {
            tenantId,
            cafeId: branch.cafeId,
            branchId: branch.id,
            membershipId: membership.id,
            customerId: customerId!,
            cashierId: cashier.id,
            grossAmount: toPrismaDecimal(grossMinor),
            discountAmount: toPrismaDecimal(discountMinor),
            netEligibleAmount: toPrismaDecimal(netEligibleMinor),
            amount: toPrismaDecimal(netEligibleMinor),
            currency,
            pointsEarned: calc?.pointsEarned ?? 0,
            loyaltyProgramId: activeProgram?.id ?? null,
            loyaltyProgramType: activeProgram?.type ?? null,
            loyaltyProgramVersion: activeProgram?.version ?? null,
            calculationSnapshot: (calc?.snapshot ?? undefined) as
              | Prisma.InputJsonValue
              | undefined,
            status: PurchaseStatus.COMPLETED,
            idempotencyKey: dto.idempotencyKey,
            completedAt: now,
          },
          include: {
            branch: { select: { id: true, name: true } },
            cafe: { select: { id: true, name: true } },
          },
        });

        let updatedPointsBalance: number | null = null;
        let updatedVisitsCount: number | null = null;
        let updatedSpendingAmount: string | null = null;

        if (
          calc &&
          calc.programType === LoyaltyProgramType.POINTS_BASED &&
          calc.pointsEarned > 0
        ) {
          const account = await tx.loyaltyAccount.upsert({
            where: {
              cafeId_customerId: {
                cafeId: branch.cafeId,
                customerId: customerId!,
              },
            },
            create: {
              tenantId,
              cafeId: branch.cafeId,
              customerId: customerId!,
              membershipId: membership.id,
              pointsBalance: calc.pointsEarned,
              lifetimePoints: calc.pointsEarned,
            },
            update: {
              pointsBalance: { increment: calc.pointsEarned },
              lifetimePoints: { increment: calc.pointsEarned },
            },
          });

          updatedPointsBalance = account.pointsBalance;

          await tx.loyaltyTransaction.create({
            data: {
              tenantId,
              cafeId: branch.cafeId,
              customerId: customerId!,
              loyaltyAccountId: account.id,
              purchaseId: purchase.id,
              transactionType: LoyaltyTransactionType.EARN,
              points: calc.pointsEarned,
              balanceAfter: account.pointsBalance,
              description: `Earned ${calc.pointsEarned} points from purchase`,
              metadata: {
                programVersion: calc.programVersion,
                netEligibleAmount: fromMinorUnits(netEligibleMinor),
              },
              expiresAt: calc.pointsExpiresAt,
            },
          });
        }

        if (
          calc &&
          calc.programType === LoyaltyProgramType.VISITS_BASED &&
          calc.visitsEarned > 0
        ) {
          const progress = await tx.customerLoyaltyProgress.upsert({
            where: {
              cafeId_customerId: {
                cafeId: branch.cafeId,
                customerId: customerId!,
              },
            },
            create: {
              tenantId,
              cafeId: branch.cafeId,
              customerId: customerId!,
              membershipId: membership.id,
              qualifyingVisitsCount: calc.visitsEarned,
              lifetimeQualifyingVisits: calc.visitsEarned,
            },
            update: {
              qualifyingVisitsCount: { increment: calc.visitsEarned },
              lifetimeQualifyingVisits: { increment: calc.visitsEarned },
            },
          });

          updatedVisitsCount = progress.qualifyingVisitsCount;

          await tx.loyaltyProgressEvent.create({
            data: {
              tenantId,
              cafeId: branch.cafeId,
              customerId: customerId!,
              progressId: progress.id,
              purchaseId: purchase.id,
              eventType: LoyaltyProgressEventType.VISIT_EARNED,
              visitsDelta: calc.visitsEarned,
              spendingDelta: toPrismaDecimal(0n),
              visitsAfter: progress.qualifyingVisitsCount,
              spendingAfter: progress.qualifyingSpendingAmount,
              description: 'Qualifying purchase counted toward visit loyalty progress',
              metadata: {
                programVersion: calc.programVersion,
                netEligibleAmount: fromMinorUnits(netEligibleMinor),
              },
            },
          });
        }

        if (
          calc &&
          calc.programType === LoyaltyProgramType.SPENDING_BASED &&
          calc.spendingEarnedMinor > 0n
        ) {
          const spendingDec = toPrismaDecimal(calc.spendingEarnedMinor);
          const progress = await tx.customerLoyaltyProgress.upsert({
            where: {
              cafeId_customerId: {
                cafeId: branch.cafeId,
                customerId: customerId!,
              },
            },
            create: {
              tenantId,
              cafeId: branch.cafeId,
              customerId: customerId!,
              membershipId: membership.id,
              qualifyingSpendingAmount: spendingDec,
              lifetimeQualifyingSpending: spendingDec,
            },
            update: {
              qualifyingSpendingAmount: { increment: spendingDec },
              lifetimeQualifyingSpending: { increment: spendingDec },
            },
          });

          updatedSpendingAmount = progress.qualifyingSpendingAmount.toFixed(2);

          await tx.loyaltyProgressEvent.create({
            data: {
              tenantId,
              cafeId: branch.cafeId,
              customerId: customerId!,
              progressId: progress.id,
              purchaseId: purchase.id,
              eventType: LoyaltyProgressEventType.SPENDING_EARNED,
              visitsDelta: 0,
              spendingDelta: spendingDec,
              visitsAfter: progress.qualifyingVisitsCount,
              spendingAfter: progress.qualifyingSpendingAmount,
              description: `Added ${fromMinorUnits(calc.spendingEarnedMinor)} ${currency} to qualifying spending`,
              metadata: {
                programVersion: calc.programVersion,
              },
            },
          });
        }

        return {
          purchase,
          idempotentReplay: false,
          loyaltyOutcome: calc
            ? {
                programId: calc.programId,
                programType: calc.programType,
                programVersion: calc.programVersion,
                eligible: calc.eligible,
                reason: calc.reason,
                pointsEarned: calc.pointsEarned,
                visitsEarned: calc.visitsEarned,
                spendingEarned: fromMinorUnits(calc.spendingEarnedMinor),
                updatedPointsBalance,
                updatedVisitsCount,
                updatedSpendingAmount,
              }
            : null,
        };
      });

      await this.auditService.log({
        tenantId,
        actorId: cashier.id,
        action: 'PURCHASE_CREATED',
        entityType: 'Purchase',
        entityId: result.purchase.id,
        metadata: {
          cafeId: branch.cafeId,
          branchId: branch.id,
          customerId,
          netEligibleAmount: fromMinorUnits(netEligibleMinor),
          pointsEarned: calc?.pointsEarned ?? 0,
        },
      });

      return result;
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const replay = await this.prisma.purchase.findUnique({
          where: {
            tenantId_idempotencyKey: {
              tenantId,
              idempotencyKey: dto.idempotencyKey,
            },
          },
        });
        if (replay) {
          return { purchase: replay, idempotentReplay: true };
        }
      }
      throw error;
    }
  }

  async refundPurchase(
    tenantId: string,
    actorId: string,
    purchaseId: string,
    dto: RefundPurchaseDto,
  ) {
    const now = new Date();

    const refunded = await this.prisma.$transaction(async (tx) => {
      const purchase = await tx.purchase.findFirst({
        where: { id: purchaseId, tenantId },
      });
      if (!purchase) {
        throw new NotFoundException('Purchase not found in this tenant');
      }

      if (purchase.status !== PurchaseStatus.COMPLETED) {
        throw new ConflictException(
          `Purchase cannot be refunded from status ${purchase.status}`,
        );
      }

      // Atomic conditional update prevents concurrent duplicate refunds
      const updated = await tx.purchase.updateMany({
        where: {
          id: purchase.id,
          tenantId,
          status: PurchaseStatus.COMPLETED,
        },
        data: {
          status: PurchaseStatus.REFUNDED,
          refundedAt: now,
          refundedById: actorId,
          refundReason: dto.reason?.trim() ?? null,
          refundIdempotencyKey: dto.idempotencyKey ?? null,
        },
      });

      if (updated.count !== 1) {
        throw new ConflictException('Purchase has already been refunded');
      }

      const snapshot = (purchase.calculationSnapshot ?? {}) as Record<
        string,
        unknown
      >;

      // Reverse POINTS_BASED earning (append-only REFUND ledger entry; allows negative recovery balance if already spent)
      if (
        purchase.loyaltyProgramType === LoyaltyProgramType.POINTS_BASED &&
        purchase.pointsEarned > 0
      ) {
        const account = await tx.loyaltyAccount.findUnique({
          where: {
            cafeId_customerId: {
              cafeId: purchase.cafeId,
              customerId: purchase.customerId,
            },
          },
        });
        if (account) {
          const nextAccount = await tx.loyaltyAccount.update({
            where: { id: account.id },
            data: {
              pointsBalance: { decrement: purchase.pointsEarned },
            },
          });

          await tx.loyaltyTransaction.create({
            data: {
              tenantId,
              cafeId: purchase.cafeId,
              customerId: purchase.customerId,
              loyaltyAccountId: account.id,
              purchaseId: purchase.id,
              transactionType: LoyaltyTransactionType.REFUND,
              points: -purchase.pointsEarned,
              balanceAfter: nextAccount.pointsBalance,
              description: `Points reversed due to purchase refund${dto.reason ? `: ${dto.reason}` : ''}`,
              metadata: {
                negativeBalanceRecoveryApplied: nextAccount.pointsBalance < 0,
              },
            },
          });
        }
      }

      // Reverse VISITS_BASED earning
      if (purchase.loyaltyProgramType === LoyaltyProgramType.VISITS_BASED) {
        const visitsEarned = Number(snapshot.visitsEarned ?? 0);
        if (visitsEarned > 0) {
          const progress = await tx.customerLoyaltyProgress.findUnique({
            where: {
              cafeId_customerId: {
                cafeId: purchase.cafeId,
                customerId: purchase.customerId,
              },
            },
          });
          if (progress) {
            const nextVisits = Math.max(
              0,
              progress.qualifyingVisitsCount - visitsEarned,
            );
            const nextProgress = await tx.customerLoyaltyProgress.update({
              where: { id: progress.id },
              data: { qualifyingVisitsCount: nextVisits },
            });

            await tx.loyaltyProgressEvent.create({
              data: {
                tenantId,
                cafeId: purchase.cafeId,
                customerId: purchase.customerId,
                progressId: progress.id,
                purchaseId: purchase.id,
                eventType: LoyaltyProgressEventType.VISIT_REVERSED,
                visitsDelta: -visitsEarned,
                spendingDelta: toPrismaDecimal(0n),
                visitsAfter: nextProgress.qualifyingVisitsCount,
                spendingAfter: nextProgress.qualifyingSpendingAmount,
                description: 'Visit progress reversed due to purchase refund',
              },
            });
          }
        }
      }

      // Reverse SPENDING_BASED earning
      if (purchase.loyaltyProgramType === LoyaltyProgramType.SPENDING_BASED) {
        const spendingStr = snapshot.spendingEarned as string | undefined;
        const spendingMinor = spendingStr ? toMinorUnits(spendingStr) : 0n;
        if (spendingMinor > 0n) {
          const progress = await tx.customerLoyaltyProgress.findUnique({
            where: {
              cafeId_customerId: {
                cafeId: purchase.cafeId,
                customerId: purchase.customerId,
              },
            },
          });
          if (progress) {
            const currentMinor = toMinorUnits(progress.qualifyingSpendingAmount);
            const nextMinor =
              currentMinor > spendingMinor ? currentMinor - spendingMinor : 0n;
            const nextProgress = await tx.customerLoyaltyProgress.update({
              where: { id: progress.id },
              data: { qualifyingSpendingAmount: toPrismaDecimal(nextMinor) },
            });

            await tx.loyaltyProgressEvent.create({
              data: {
                tenantId,
                cafeId: purchase.cafeId,
                customerId: purchase.customerId,
                progressId: progress.id,
                purchaseId: purchase.id,
                eventType: LoyaltyProgressEventType.SPENDING_REVERSED,
                visitsDelta: 0,
                spendingDelta: toPrismaDecimal(-spendingMinor),
                visitsAfter: nextProgress.qualifyingVisitsCount,
                spendingAfter: nextProgress.qualifyingSpendingAmount,
                description: `Spending progress reversed (${fromMinorUnits(spendingMinor)}) due to purchase refund`,
              },
            });
          }
        }
      }

      return tx.purchase.findUniqueOrThrow({ where: { id: purchase.id } });
    });

    await this.auditService.log({
      tenantId,
      actorId,
      action: 'PURCHASE_REFUNDED',
      entityType: 'Purchase',
      entityId: refunded.id,
      metadata: { reason: dto.reason ?? null },
    });

    return refunded;
  }

  async listMyPurchases(customerId: string, query: ListPurchasesQueryDto) {
    const where: Prisma.PurchaseWhereInput = {
      customerId,
      ...(query.cafeId ? { cafeId: query.cafeId } : {}),
      ...(query.status ? { status: query.status } : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.purchase.findMany({
        where,
        skip: query.skip,
        take: query.limit,
        orderBy: { createdAt: 'desc' },
        include: {
          cafe: { select: { id: true, name: true } },
          branch: { select: { id: true, name: true } },
        },
      }),
      this.prisma.purchase.count({ where }),
    ]);

    return buildPaginatedResult(items, total, query.page, query.limit);
  }

  async listCafePurchases(
    tenantId: string,
    cafeId: string,
    query: ListPurchasesQueryDto,
  ) {
    const cafe = await this.prisma.cafe.findFirst({
      where: { id: cafeId, tenantId, deletedAt: null },
      select: { id: true },
    });
    if (!cafe) {
      throw new NotFoundException('Cafe not found in this tenant');
    }

    const where: Prisma.PurchaseWhereInput = {
      tenantId,
      cafeId,
      ...(query.branchId ? { branchId: query.branchId } : {}),
      ...(query.status ? { status: query.status } : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.purchase.findMany({
        where,
        skip: query.skip,
        take: query.limit,
        orderBy: { createdAt: 'desc' },
        include: {
          customer: { select: { id: true, fullName: true } },
          branch: { select: { id: true, name: true } },
          cashier: { select: { id: true, fullName: true } },
        },
      }),
      this.prisma.purchase.count({ where }),
    ]);

    return buildPaginatedResult(items, total, query.page, query.limit);
  }

  async getPurchaseById(
    purchaseId: string,
    actor: AuthenticatedUser,
    headerTenantId?: string,
  ) {
    const purchase = await this.prisma.purchase.findUnique({
      where: { id: purchaseId },
      include: {
        cafe: { select: { id: true, name: true } },
        branch: { select: { id: true, name: true } },
        customer: { select: { id: true, fullName: true } },
        loyaltyTransactions: { orderBy: { createdAt: 'asc' } },
        loyaltyProgressEvents: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!purchase) {
      throw new NotFoundException('Purchase not found');
    }

    if (
      purchase.customerId === actor.id ||
      actor.platformRole === PlatformRole.SUPER_ADMIN
    ) {
      return purchase;
    }

    if (headerTenantId && headerTenantId === purchase.tenantId) {
      const staff = await this.prisma.tenantMember.findUnique({
        where: {
          tenantId_userId: { tenantId: purchase.tenantId, userId: actor.id },
        },
      });
      if (staff && staff.status === TenantMemberStatus.ACTIVE) {
        return purchase;
      }
    }

    throw new ForbiddenException('You do not have access to this purchase');
  }
}
