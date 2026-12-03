import { ThrottlerStorage } from '@nestjs/throttler';
import { PrismaService } from '../../database/prisma.service';

export interface ThrottlerStorageRecord {
  totalHits: number;
  timeToExpire: number;
  isBlocked: boolean;
  timeToBlockExpire: number;
}

/**
 * Distributed PostgreSQL-backed ThrottlerStorage suitable for multi-replica deployments.
 * Uses an atomic INSERT ... ON CONFLICT DO UPDATE upsert on rate_limit_entries so all
 * API replicas share consistent rate-limit windows without requiring external Redis.
 */
export class PostgresThrottlerStorage implements ThrottlerStorage {
  constructor(private readonly prisma: PrismaService) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    const compositeKey = `${throttlerName}:${key}`;
    const now = new Date();
    const nextExpiresAt = new Date(now.getTime() + ttl);

    const rows = await this.prisma.$queryRaw<
      Array<{
        total_hits: number;
        expires_at: Date;
        blocked_until: Date | null;
      }>
    >`
      INSERT INTO "rate_limit_entries" ("key", "total_hits", "expires_at", "blocked_until")
      VALUES (${compositeKey}, 1, ${nextExpiresAt}, NULL)
      ON CONFLICT ("key") DO UPDATE SET
        "total_hits" = CASE
          WHEN "rate_limit_entries"."expires_at" <= ${now} THEN 1
          ELSE "rate_limit_entries"."total_hits" + 1
        END,
        "expires_at" = CASE
          WHEN "rate_limit_entries"."expires_at" <= ${now} THEN ${nextExpiresAt}
          ELSE "rate_limit_entries"."expires_at"
        END,
        "blocked_until" = CASE
          WHEN "rate_limit_entries"."expires_at" <= ${now} THEN NULL
          ELSE "rate_limit_entries"."blocked_until"
        END
      RETURNING "total_hits", "expires_at", "blocked_until"
    `;

    const row = rows[0];
    const totalHits = Number(row.total_hits);
    const expiresAt = new Date(row.expires_at);
    let blockedUntil = row.blocked_until ? new Date(row.blocked_until) : null;

    let isBlocked = Boolean(blockedUntil && blockedUntil > now);
    if (!isBlocked && totalHits > limit && blockDuration > 0) {
      blockedUntil = new Date(now.getTime() + blockDuration);
      isBlocked = true;
      await this.prisma.rateLimitEntry.update({
        where: { key: compositeKey },
        data: { blockedUntil },
      });
    }

    const timeToExpire = Math.max(
      0,
      Math.ceil((expiresAt.getTime() - now.getTime()) / 1000),
    );
    const timeToBlockExpire =
      isBlocked && blockedUntil
        ? Math.max(0, Math.ceil((blockedUntil.getTime() - now.getTime()) / 1000))
        : 0;

    return {
      totalHits,
      timeToExpire,
      isBlocked,
      timeToBlockExpire,
    };
  }
}
