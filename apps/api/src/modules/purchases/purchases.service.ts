import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  LoyaltyAllocationType,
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
import {
  LoyaltyCalculationResult,
  LoyaltyEngineService,
} from '../loyalty/loyalty-engine.service';
import { LoyaltyExpirationService } from '../loyalty/loyalty-expiration.service';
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
    private readonly staffAuth: StaffAuthorizationService,
    private readonly qrService: QrService,
    private readonly loyaltyEngine: LoyaltyEngineService,
    private readonly expirationService: LoyaltyExpirationService,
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

    // 1. Validate decimal-safe monetary amounts (strict <= 2 decimal places)
    let grossMinor: bigint;
    let discountMinor: bigint;
    try {
      grossMinor = toMinorUnits(dto.grossAmount);
      discountMinor = toMinorUnits(dto.discountAmount ?? '0.00');
    } catch {
      throw new BadRequestException(
        'Invalid monetary amount format (up to 2 decimal places allowed)',
      );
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
    const currency = (dto.currency ?? 'EGP').trim().toUpperCase();

    // 2. Enforce branch, cafe & staff authorization BEFORE idempotency lookup!
    const branch = await this.staffAuth.assertBranchAccess(
      cashier,
      tenantId,
      staffRole,
      staffBranchId,
      dto.branchId,
    );

    // 3. Resolve customer & verify active cafe membership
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

    // 4. Cafe-scoped idempotency with request payload fingerprinting
    const requestHash = sha256(
      JSON.stringify({
        branchId: branch.id,
        customerId: customerId!,
        grossAmount: fromMinorUnits(grossMinor),
        discountAmount: fromMinorUnits(discountMinor),
        currency,
      }),
    );

    const existing = await this.prisma.purchase.findUnique({
      where: {
        cafeId_idempotencyKey: {
          cafeId: branch.cafeId,
          idempotencyKey: dto.idempotencyKey,
        },
      },
      include: {
        branch: { select: { id: true, name: true } },
        cafe: { select: { id: true, name: true } },
      },
    });
    if (existing) {
      if (existing.requestHash && existing.requestHash !== requestHash) {
        throw new ConflictException(
          'Idempotency key already used with different request parameters',
        );
      }
      return {
        purchase: existing,
        idempotentReplay: true,
      };
    }

    const now = new Date();

    // 5. Atomic DB transaction serialized by canonical lock on memberships row
    const result = await runWithTxRetry(() =>
      this.prisma.$transaction(async (tx) => {
        // Canonical per-(customer, cafe) lock serializes concurrent purchases, refunds & redemptions
        // Re-read membership status inside the lock to prevent suspended-membership TOCTOU races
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

        // Re-check cafe-scoped idempotency inside lock
        const lockedReplay = await tx.purchase.findUnique({
          where: {
            cafeId_idempotencyKey: {
              cafeId: branch.cafeId,
              idempotencyKey: dto.idempotencyKey,
            },
          },
          include: {
            branch: { select: { id: true, name: true } },
            cafe: { select: { id: true, name: true } },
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
          return {
            purchase: lockedReplay,
            idempotentReplay: true,
            loyaltyOutcome: null,
          };
        }

        // Load cafe's ACTIVE loyalty program inside transaction
        const activeProgram = await tx.loyaltyProgram.findFirst({
          where: {
            tenantId,
            cafeId: branch.cafeId,
            status: LoyaltyProgramStatus.ACTIVE,
          },
        });

        let calc: LoyaltyCalculationResult | null = null;
        if (activeProgram) {
          calc = this.loyaltyEngine.calculateForPurchase(activeProgram, {
            netEligibleMinor,
            now,
          });
        }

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
            requestHash,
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
          let account = await tx.loyaltyAccount.findUnique({
            where: {
              cafeId_customerId: {
                cafeId: branch.cafeId,
                customerId: customerId!,
              },
            },
          });

          let absorbedDeficit = 0;
          if (!account) {
            account = await tx.loyaltyAccount.create({
              data: {
                tenantId,
                cafeId: branch.cafeId,
                customerId: customerId!,
                membershipId: membership.id,
                pointsBalance: calc.pointsEarned,
                outstandingDeficit: 0,
                lifetimePoints: calc.pointsEarned,
              },
            });
          } else {
            // Settle any expired buckets before crediting new points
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
              currentDeficit > 0
                ? Math.min(calc.pointsEarned, currentDeficit)
                : 0;
            const nextOutstandingDeficit = Math.max(
              0,
              currentDeficit - absorbedDeficit,
            );

            account = await tx.loyaltyAccount.update({
              where: { id: account.id },
              data: {
                pointsBalance: { increment: calc.pointsEarned },
                outstandingDeficit: nextOutstandingDeficit,
                lifetimePoints: { increment: calc.pointsEarned },
              },
            });
          }

          updatedPointsBalance = account.pointsBalance;
          const bucketRemaining = calc.pointsEarned - absorbedDeficit;

          const earnTx = await tx.loyaltyTransaction.create({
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
                ...(absorbedDeficit > 0
                  ? {
                      absorbedDeficit,
                      outstandingDeficitAfter: account.outstandingDeficit,
                    }
                  : {}),
              },
              expiresAt: calc.pointsExpiresAt,
            },
          });

          const createdBucket = await tx.loyaltyPointBucket.create({
            data: {
              tenantId,
              cafeId: branch.cafeId,
              customerId: customerId!,
              loyaltyAccountId: account.id,
              earnTransactionId: earnTx.id,
              purchaseId: purchase.id,
              initialPoints: calc.pointsEarned,
              remainingPoints: bucketRemaining,
              absorbedDeficitPoints: absorbedDeficit,
              expiresAt: calc.pointsExpiresAt,
            },
          });

          if (absorbedDeficit > 0) {
            await tx.loyaltyPointAllocation.create({
              data: {
                tenantId,
                cafeId: branch.cafeId,
                loyaltyAccountId: account.id,
                bucketId: createdBucket.id,
                loyaltyTransactionId: earnTx.id,
                allocationType: LoyaltyAllocationType.DEFICIT_ABSORB,
                points: absorbedDeficit,
              },
            });
          }
        }

        if (
          calc &&
          calc.programType === LoyaltyProgramType.VISITS_BASED &&
          calc.visitsEarned > 0
        ) {
          let progress = await tx.customerLoyaltyProgress.findUnique({
            where: {
              cafeId_customerId: {
                cafeId: branch.cafeId,
                customerId: customerId!,
              },
            },
          });

          if (!progress) {
            progress = await tx.customerLoyaltyProgress.create({
              data: {
                tenantId,
                cafeId: branch.cafeId,
                customerId: customerId!,
                membershipId: membership.id,
                qualifyingVisitsCount: calc.visitsEarned,
                lifetimeQualifyingVisits: calc.visitsEarned,
              },
            });
          } else {
            progress = await tx.customerLoyaltyProgress.update({
              where: { id: progress.id },
              data: {
                qualifyingVisitsCount: { increment: calc.visitsEarned },
                lifetimeQualifyingVisits: { increment: calc.visitsEarned },
              },
            });
          }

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
              description:
                'Qualifying purchase counted toward visit loyalty progress',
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
          let progress = await tx.customerLoyaltyProgress.findUnique({
            where: {
              cafeId_customerId: {
                cafeId: branch.cafeId,
                customerId: customerId!,
              },
            },
          });

          if (!progress) {
            progress = await tx.customerLoyaltyProgress.create({
              data: {
                tenantId,
                cafeId: branch.cafeId,
                customerId: customerId!,
                membershipId: membership.id,
                qualifyingSpendingAmount: spendingDec,
                lifetimeQualifyingSpending: spendingDec,
              },
            });
          } else {
            progress = await tx.customerLoyaltyProgress.update({
              where: { id: progress.id },
              data: {
                qualifyingSpendingAmount: { increment: spendingDec },
                lifetimeQualifyingSpending: { increment: spendingDec },
              },
            });
          }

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
      }),
    );

    if (!result.idempotentReplay) {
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
          pointsEarned: result.purchase.pointsEarned,
        },
      });
    }

    return result;
  }

  async refundPurchase(
    tenantId: string,
    actor: AuthenticatedUser,
    staffRole: TenantRole | 'SUPER_ADMIN',
    staffBranchId: string | null | undefined,
    purchaseId: string,
    dto: RefundPurchaseDto,
  ) {
    const preCheck = await this.prisma.purchase.findFirst({
      where: { id: purchaseId, tenantId },
    });
    if (!preCheck) {
      throw new NotFoundException('Purchase not found in this tenant');
    }

    await this.staffAuth.assertBranchAccess(
      actor,
      tenantId,
      staffRole,
      staffBranchId,
      preCheck.branchId,
      { requireActive: false },
    );

    // Idempotent replay for identical refund idempotency key
    if (
      dto.idempotencyKey &&
      preCheck.status === PurchaseStatus.REFUNDED &&
      preCheck.refundIdempotencyKey === dto.idempotencyKey
    ) {
      return preCheck;
    }

    const now = new Date();

    const { refunded, wasReplay } = await runWithTxRetry(() =>
      this.prisma.$transaction(async (tx) => {
        // Canonical lock order: memberships FIRST, then purchase
        await tx.$queryRaw`
          SELECT "id" FROM "memberships" WHERE "id" = ${preCheck.membershipId}::uuid FOR UPDATE
        `;

        const purchase = await tx.purchase.findFirst({
          where: { id: purchaseId, tenantId },
        });
        if (!purchase) {
          throw new NotFoundException('Purchase not found in this tenant');
        }

        if (
          dto.idempotencyKey &&
          purchase.status === PurchaseStatus.REFUNDED &&
          purchase.refundIdempotencyKey === dto.idempotencyKey
        ) {
          return { refunded: purchase, wasReplay: true };
        }

        if (purchase.status !== PurchaseStatus.COMPLETED) {
          throw new ConflictException(
            `Purchase cannot be refunded from status ${purchase.status}`,
          );
        }

        let updated: Prisma.BatchPayload;
        try {
          updated = await tx.purchase.updateMany({
            where: {
              id: purchase.id,
              tenantId,
              status: PurchaseStatus.COMPLETED,
            },
            data: {
              status: PurchaseStatus.REFUNDED,
              refundedAt: now,
              refundedById: actor.id,
              refundReason: dto.reason?.trim() ?? null,
              refundIdempotencyKey: dto.idempotencyKey ?? null,
            },
          });
        } catch (error) {
          if (
            error instanceof Prisma.PrismaClientKnownRequestError &&
            error.code === 'P2002'
          ) {
            throw new ConflictException(
              'Refund idempotency key already used for another purchase in this cafe',
            );
          }
          throw error;
        }

        if (updated.count !== 1) {
          throw new ConflictException('Purchase has already been refunded');
        }

        const snapshot = (purchase.calculationSnapshot ?? {}) as Record<
          string,
          unknown
        >;

        // Reverse POINTS_BASED earning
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
            const settledBalance =
              await this.expirationService.settleExpiredBuckets(
                tx,
                account,
                now,
              );
            const reversal =
              await this.expirationService.reversePurchasePointsFromBuckets(
                tx,
                account.id,
                purchase.id,
                purchase.pointsEarned,
                now,
              );

            let nextBalance = settledBalance;
            let nextOutstandingDeficit = account.outstandingDeficit;

            if (reversal.reversiblePoints > 0) {
              const updatedAccount = await tx.loyaltyAccount.update({
                where: { id: account.id },
                data: {
                  pointsBalance: { decrement: reversal.reversiblePoints },
                  ...(reversal.unrecoveredDeficit > 0
                    ? {
                        outstandingDeficit: {
                          increment: reversal.unrecoveredDeficit,
                        },
                      }
                    : {}),
                },
              });
              nextBalance = updatedAccount.pointsBalance;
              nextOutstandingDeficit = updatedAccount.outstandingDeficit;
            }

            const refundTx = await tx.loyaltyTransaction.create({
              data: {
                tenantId,
                cafeId: purchase.cafeId,
                customerId: purchase.customerId,
                loyaltyAccountId: account.id,
                purchaseId: purchase.id,
                transactionType: LoyaltyTransactionType.REFUND,
                points: -reversal.reversiblePoints,
                balanceAfter: nextBalance,
                description:
                  reversal.reversiblePoints > 0
                    ? `Points reversed due to purchase refund${dto.reason ? `: ${dto.reason}` : ''}`
                    : `Purchase refunded (earned points had already expired; no balance deduction)${dto.reason ? `: ${dto.reason}` : ''}`,
                metadata: {
                  originalPointsEarned: purchase.pointsEarned,
                  reversiblePoints: reversal.reversiblePoints,
                  alreadyExpiredPoints: reversal.alreadyExpiredPoints,
                  fromOwnBucket: reversal.fromOwnBucket,
                  offsetFromOtherBuckets: reversal.offsetFromOtherBuckets,
                  offsetBuckets: reversal.offsetBuckets,
                  unrecoveredDeficit: reversal.unrecoveredDeficit,
                  outstandingDeficitAfter: nextOutstandingDeficit,
                  negativeBalanceRecoveryApplied: nextBalance < 0,
                },
              },
            });

            // Write immutable REFUND_OWN and REFUND_OFFSET allocation records
            for (const own of reversal.ownBucketDeductions) {
              await tx.loyaltyPointAllocation.create({
                data: {
                  tenantId,
                  cafeId: purchase.cafeId,
                  loyaltyAccountId: account.id,
                  bucketId: own.bucketId,
                  loyaltyTransactionId: refundTx.id,
                  allocationType: LoyaltyAllocationType.REFUND_OWN,
                  points: own.refunded,
                },
              });
            }

            for (const off of reversal.offsetBuckets) {
              await tx.loyaltyPointAllocation.create({
                data: {
                  tenantId,
                  cafeId: purchase.cafeId,
                  loyaltyAccountId: account.id,
                  bucketId: off.bucketId,
                  loyaltyTransactionId: refundTx.id,
                  allocationType: LoyaltyAllocationType.REFUND_OFFSET,
                  points: off.offset,
                },
              });
            }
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
              const clampedAtZero =
                progress.qualifyingVisitsCount < visitsEarned;
              const unrecoveredDelta = clampedAtZero
                ? visitsEarned - progress.qualifyingVisitsCount
                : 0;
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
                  metadata: { clampedAtZero, unrecoveredDelta },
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
              const currentMinor = toMinorUnits(
                progress.qualifyingSpendingAmount,
              );
              const clampedAtZero = currentMinor < spendingMinor;
              const unrecoveredMinor = clampedAtZero
                ? spendingMinor - currentMinor
                : 0n;
              const nextMinor = clampedAtZero ? 0n : currentMinor - spendingMinor;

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
                  metadata: {
                    clampedAtZero,
                    unrecoveredDelta: fromMinorUnits(unrecoveredMinor),
                  },
                },
              });
            }
          }
        }

        const saved = await tx.purchase.findUniqueOrThrow({
          where: { id: purchase.id },
        });
        return { refunded: saved, wasReplay: false };
      }),
    );

    if (!wasReplay) {
      await this.auditService.log({
        tenantId,
        actorId: actor.id,
        action: 'PURCHASE_REFUNDED',
        entityType: 'Purchase',
        entityId: refunded.id,
        metadata: { reason: dto.reason ?? null },
      });
    }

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
    actor: AuthenticatedUser,
    staffRole: TenantRole | 'SUPER_ADMIN',
    staffBranchId: string | null | undefined,
    cafeId: string,
    query: ListPurchasesQueryDto,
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
        : query.branchId;

    const where: Prisma.PurchaseWhereInput = {
      tenantId,
      cafeId,
      ...(effectiveBranchId ? { branchId: effectiveBranchId } : {}),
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
      // AUD-007: Verify active tenant AND active staff membership
      const staff = await this.staffAuth.resolveActiveStaffForTenant(
        actor,
        purchase.tenantId,
      );
      if (staff) {
        if (staff.role === 'SUPER_ADMIN' || staff.role === TenantRole.OWNER) {
          return purchase;
        }
        if (staff.role === TenantRole.CASHIER) {
          if (staff.branchId && staff.branchId === purchase.branchId) {
            return purchase;
          }
          throw new ForbiddenException(
            'Cashier is not authorized to view purchases from another branch',
          );
        }
        if (staff.role === TenantRole.MANAGER) {
          if (!staff.branchId || staff.branchId === purchase.branchId) {
            return purchase;
          }
          throw new ForbiddenException(
            'Branch manager is not authorized to view purchases from another branch',
          );
        }
      }
    }

    throw new ForbiddenException('You do not have access to this purchase');
  }
}
