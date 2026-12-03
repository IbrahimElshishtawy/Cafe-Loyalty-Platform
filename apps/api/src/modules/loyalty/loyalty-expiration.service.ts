import { BadRequestException, Injectable } from '@nestjs/common';
import {
  LoyaltyAllocationType,
  LoyaltyTransactionType,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

@Injectable()
export class LoyaltyExpirationService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Read-only deterministic available balance excluding any unsettled expired buckets.
   * Guarantees expired points are never shown as available even without a cron job.
   */
  async getEffectiveAvailablePoints(
    loyaltyAccountId: string,
    storedPointsBalance: number,
    now: Date = new Date(),
  ): Promise<number> {
    if (storedPointsBalance <= 0) {
      return storedPointsBalance;
    }

    const agg = await this.prisma.loyaltyPointBucket.aggregate({
      where: {
        loyaltyAccountId,
        remainingPoints: { gt: 0 },
        expiresAt: { lte: now },
      },
      _sum: { remainingPoints: true },
    });

    const expiredUnsettled = agg._sum.remainingPoints ?? 0;
    return Math.max(0, storedPointsBalance - expiredUnsettled);
  }

  /**
   * Synchronously settles all due expired buckets inside an active row-locked transaction.
   * Appends an immutable EXPIRE transaction and EXPIRE LoyaltyPointAllocation records
   * for every mutated bucket. Never silently mutates buckets without a ledger entry.
   */
  async settleExpiredBuckets(
    tx: Prisma.TransactionClient,
    account: {
      id: string;
      tenantId: string;
      cafeId: string;
      customerId: string;
      pointsBalance: number;
    },
    now: Date = new Date(),
  ): Promise<number> {
    const dueBuckets = await tx.$queryRaw<
      Array<{ id: string; remaining_points: number }>
    >`
      SELECT "id", "remaining_points"
      FROM "loyalty_point_buckets"
      WHERE "loyalty_account_id" = ${account.id}::uuid
        AND "remaining_points" > 0
        AND "expires_at" IS NOT NULL
        AND "expires_at" <= ${now}
      ORDER BY "expires_at" ASC, "created_at" ASC
      FOR UPDATE
    `;

    if (dueBuckets.length === 0) {
      return account.pointsBalance;
    }

    const totalExpired = dueBuckets.reduce(
      (sum, b) => sum + Number(b.remaining_points),
      0,
    );

    const deduct =
      account.pointsBalance > 0
        ? Math.min(account.pointsBalance, totalExpired)
        : 0;

    // Never silently expire buckets without a corresponding EXPIRE transaction & allocation
    if (deduct <= 0) {
      return account.pointsBalance;
    }

    const bucketIds = dueBuckets.map((b) => b.id);

    const updated = await tx.loyaltyAccount.update({
      where: { id: account.id },
      data: { pointsBalance: { decrement: deduct } },
    });

    const expireTx = await tx.loyaltyTransaction.create({
      data: {
        tenantId: account.tenantId,
        cafeId: account.cafeId,
        customerId: account.customerId,
        loyaltyAccountId: account.id,
        transactionType: LoyaltyTransactionType.EXPIRE,
        points: -deduct,
        balanceAfter: updated.pointsBalance,
        description: `Expired ${deduct} points`,
        metadata: {
          expiredBucketIds: bucketIds,
          totalExpiredBucketPoints: totalExpired,
        },
      },
    });

    // Mutate each due bucket and write an immutable EXPIRE allocation record
    let remainingToExpire = deduct;
    for (const bucket of dueBuckets) {
      if (remainingToExpire <= 0) break;
      const available = Number(bucket.remaining_points);
      const expiredAmt = Math.min(available, remainingToExpire);
      if (expiredAmt <= 0) continue;

      await tx.loyaltyPointBucket.update({
        where: { id: bucket.id },
        data: {
          remainingPoints: { decrement: expiredAmt },
          expiredPoints: { increment: expiredAmt },
          expiredAt: now,
        },
      });

      await tx.loyaltyPointAllocation.create({
        data: {
          tenantId: account.tenantId,
          cafeId: account.cafeId,
          loyaltyAccountId: account.id,
          bucketId: bucket.id,
          loyaltyTransactionId: expireTx.id,
          allocationType: LoyaltyAllocationType.EXPIRE,
          points: expiredAmt,
        },
      });

      remainingToExpire -= expiredAmt;
    }

    return updated.pointsBalance;
  }

  /**
   * Consumes unexpired point buckets in strict FIFO order (earliest expires_at first,
   * non-expiring last, then oldest created_at) inside an active row-locked transaction,
   * updating redeemedPoints and recording immutable REDEEM allocations.
   */
  async consumeBucketsFifo(
    tx: Prisma.TransactionClient,
    params: {
      tenantId: string;
      cafeId: string;
      loyaltyAccountId: string;
      loyaltyTransactionId: string;
      pointsToConsume: number;
      now?: Date;
    },
  ): Promise<Array<{ bucketId: string; consumed: number }>> {
    const {
      tenantId,
      cafeId,
      loyaltyAccountId,
      loyaltyTransactionId,
      pointsToConsume,
    } = params;
    const now = params.now ?? new Date();

    if (pointsToConsume <= 0) {
      return [];
    }

    const buckets = await tx.$queryRaw<
      Array<{ id: string; remaining_points: number }>
    >`
      SELECT "id", "remaining_points"
      FROM "loyalty_point_buckets"
      WHERE "loyalty_account_id" = ${loyaltyAccountId}::uuid
        AND "remaining_points" > 0
        AND ("expires_at" IS NULL OR "expires_at" > ${now})
      ORDER BY "expires_at" ASC NULLS LAST, "created_at" ASC
      FOR UPDATE
    `;

    const totalAvailable = buckets.reduce(
      (sum, b) => sum + Number(b.remaining_points),
      0,
    );

    if (totalAvailable < pointsToConsume) {
      throw new BadRequestException(
        'Insufficient unexpired points balance to redeem this reward',
      );
    }

    let remainingToConsume = pointsToConsume;
    const consumedLog: Array<{ bucketId: string; consumed: number }> = [];

    for (const bucket of buckets) {
      if (remainingToConsume <= 0) break;
      const available = Number(bucket.remaining_points);
      const take = Math.min(available, remainingToConsume);
      await tx.loyaltyPointBucket.update({
        where: { id: bucket.id },
        data: {
          remainingPoints: { decrement: take },
          redeemedPoints: { increment: take },
        },
      });

      await tx.loyaltyPointAllocation.create({
        data: {
          tenantId,
          cafeId,
          loyaltyAccountId,
          bucketId: bucket.id,
          loyaltyTransactionId,
          allocationType: LoyaltyAllocationType.REDEEM,
          points: take,
        },
      });

      consumedLog.push({ bucketId: bucket.id, consumed: take });
      remainingToConsume -= take;
    }

    return consumedLog;
  }

  /**
   * Reverses points earned by a refunded purchase while strictly preserving:
   *   1. Bucket conservation:
   *      initial_points = remaining + redeemed + expired + refunded + offset + absorbed_deficit
   *   2. Account balance & deficit invariant:
   *      SUM(unexpired buckets.remaining_points) === Math.max(0, account.points_balance)
   *      account.outstanding_deficit === Math.max(0, -account.points_balance)
   *   3. Every bucket mutation has a 1:1 immutable LoyaltyPointAllocation row
   *      (REFUND_OWN for the purchase's own bucket, REFUND_OFFSET for cross-bucket clawback).
   */
  async reversePurchasePointsFromBuckets(
    tx: Prisma.TransactionClient,
    loyaltyAccountId: string,
    purchaseId: string,
    fallbackPointsEarned: number,
    now: Date = new Date(),
  ): Promise<{
    reversiblePoints: number;
    alreadyExpiredPoints: number;
    fromOwnBucket: number;
    ownBucketDeductions: Array<{ bucketId: string; refunded: number }>;
    offsetFromOtherBuckets: number;
    offsetBuckets: Array<{ bucketId: string; offset: number }>;
    unrecoveredDeficit: number;
  }> {
    const purchaseBuckets = await tx.$queryRaw<
      Array<{
        id: string;
        initial_points: number;
        remaining_points: number;
        expired_points: number;
      }>
    >`
      SELECT "id", "initial_points", "remaining_points", "expired_points"
      FROM "loyalty_point_buckets"
      WHERE "purchase_id" = ${purchaseId}::uuid
        AND "loyalty_account_id" = ${loyaltyAccountId}::uuid
      FOR UPDATE
    `;

    let reversiblePoints = fallbackPointsEarned;
    let alreadyExpiredPoints = 0;
    let fromOwnBucket = 0;
    const ownBucketDeductions: Array<{ bucketId: string; refunded: number }> = [];

    if (purchaseBuckets.length > 0) {
      reversiblePoints = 0;
      for (const b of purchaseBuckets) {
        const init = Number(b.initial_points);
        const rem = Number(b.remaining_points);
        const exp = Number(b.expired_points);
        const bucketReversible = Math.max(0, init - exp);
        reversiblePoints += bucketReversible;
        alreadyExpiredPoints += exp;

        const deductOwn = Math.min(rem, bucketReversible);
        if (deductOwn > 0) {
          await tx.loyaltyPointBucket.update({
            where: { id: b.id },
            data: {
              remainingPoints: { decrement: deductOwn },
              refundedPoints: { increment: deductOwn },
            },
          });
          ownBucketDeductions.push({ bucketId: b.id, refunded: deductOwn });
          fromOwnBucket += deductOwn;
        }
      }
    }

    let clawbackRemaining = Math.max(0, reversiblePoints - fromOwnBucket);
    let offsetFromOtherBuckets = 0;
    const offsetBuckets: Array<{ bucketId: string; offset: number }> = [];

    if (clawbackRemaining > 0) {
      const otherBuckets = await tx.$queryRaw<
        Array<{ id: string; remaining_points: number }>
      >`
        SELECT "id", "remaining_points"
        FROM "loyalty_point_buckets"
        WHERE "loyalty_account_id" = ${loyaltyAccountId}::uuid
          AND "remaining_points" > 0
          AND ("expires_at" IS NULL OR "expires_at" > ${now})
        ORDER BY "expires_at" ASC NULLS LAST, "created_at" ASC
        FOR UPDATE
      `;

      for (const bucket of otherBuckets) {
        if (clawbackRemaining <= 0) break;
        const available = Number(bucket.remaining_points);
        const take = Math.min(available, clawbackRemaining);
        await tx.loyaltyPointBucket.update({
          where: { id: bucket.id },
          data: {
            remainingPoints: { decrement: take },
            offsetPoints: { increment: take },
          },
        });
        offsetBuckets.push({ bucketId: bucket.id, offset: take });
        offsetFromOtherBuckets += take;
        clawbackRemaining -= take;
      }
    }

    return {
      reversiblePoints,
      alreadyExpiredPoints,
      fromOwnBucket,
      ownBucketDeductions,
      offsetFromOtherBuckets,
      offsetBuckets,
      unrecoveredDeficit: clawbackRemaining,
    };
  }
}
