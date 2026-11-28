import { BadRequestException, Injectable } from '@nestjs/common';
import { LoyaltyTransactionType, Prisma } from '@prisma/client';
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
   * Appends an immutable EXPIRE transaction to loyalty_transactions and updates pointsBalance
   * without ever driving a positive balance negative.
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
    const bucketIds = dueBuckets.map((b) => b.id);

    await tx.loyaltyPointBucket.updateMany({
      where: { id: { in: bucketIds } },
      data: { remainingPoints: 0, expiredAt: now },
    });

    const deduct =
      account.pointsBalance > 0
        ? Math.min(account.pointsBalance, totalExpired)
        : 0;

    if (deduct <= 0) {
      return account.pointsBalance;
    }

    const updated = await tx.loyaltyAccount.update({
      where: { id: account.id },
      data: { pointsBalance: { decrement: deduct } },
    });

    await tx.loyaltyTransaction.create({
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

    return updated.pointsBalance;
  }

  /**
   * Consumes unexpired point buckets in strict FIFO order (earliest expires_at first,
   * non-expiring last, then oldest created_at) inside an active row-locked transaction.
   */
  async consumeBucketsFifo(
    tx: Prisma.TransactionClient,
    loyaltyAccountId: string,
    pointsToConsume: number,
    now: Date = new Date(),
  ): Promise<Array<{ bucketId: string; consumed: number }>> {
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
        data: { remainingPoints: available - take },
      });
      consumedLog.push({ bucketId: bucket.id, consumed: take });
      remainingToConsume -= take;
    }

    return consumedLog;
  }

  /**
   * Zeroes remaining points on any bucket created by a refunded purchase
   * so refunded points can never later expire or be redeemed.
   */
  async zeroPurchaseBucket(
    tx: Prisma.TransactionClient,
    purchaseId: string,
  ): Promise<void> {
    await tx.loyaltyPointBucket.updateMany({
      where: { purchaseId, remainingPoints: { gt: 0 } },
      data: { remainingPoints: 0 },
    });
  }
}
