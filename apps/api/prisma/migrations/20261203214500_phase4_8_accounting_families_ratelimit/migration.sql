-- Phase 4.8 Remediation:
-- 1. Relational LoyaltyPointAllocation ledger & explicit LoyaltyPointBucket disposition counters with CHECK constraints
-- 2. Explicit LoyaltyAccount.outstanding_deficit counter with CHECK constraint
-- 3. RefreshToken family_id, replaced_by_token_id, used_at for family-scoped rotation & concurrent multi-tab safety
-- 4. Distributed PostgreSQL RateLimitEntry table for multi-replica throttling

-- CreateEnum
CREATE TYPE "LoyaltyAllocationType" AS ENUM ('REDEEM', 'EXPIRE', 'REFUND_OWN', 'REFUND_OFFSET', 'DEFICIT_ABSORB');

-- AlterTable: loyalty_accounts
ALTER TABLE "loyalty_accounts"
  ADD COLUMN "outstanding_deficit" INTEGER NOT NULL DEFAULT 0;

UPDATE "loyalty_accounts"
SET "outstanding_deficit" = GREATEST(0, -"points_balance")
WHERE "points_balance" < 0;

ALTER TABLE "loyalty_accounts"
  ADD CONSTRAINT "loyalty_accounts_outstanding_deficit_non_negative"
  CHECK ("outstanding_deficit" >= 0);

-- AlterTable: loyalty_point_buckets
ALTER TABLE "loyalty_point_buckets"
  ADD COLUMN "redeemed_points" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "refunded_points" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "offset_points" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "absorbed_deficit_points" INTEGER NOT NULL DEFAULT 0;

-- Backfill historical buckets so every pre-existing row satisfies the exact disposition invariant
UPDATE "loyalty_point_buckets"
SET "redeemed_points" = GREATEST(0, "initial_points" - "remaining_points" - "expired_points")
WHERE "initial_points" > ("remaining_points" + "expired_points");

ALTER TABLE "loyalty_point_buckets"
  ADD CONSTRAINT "loyalty_point_buckets_counters_non_negative"
  CHECK (
    "initial_points" >= 0 AND
    "remaining_points" >= 0 AND
    "redeemed_points" >= 0 AND
    "expired_points" >= 0 AND
    "refunded_points" >= 0 AND
    "offset_points" >= 0 AND
    "absorbed_deficit_points" >= 0
  );

ALTER TABLE "loyalty_point_buckets"
  ADD CONSTRAINT "loyalty_point_buckets_disposition_balance"
  CHECK (
    "initial_points" = (
      "remaining_points" +
      "redeemed_points" +
      "expired_points" +
      "refunded_points" +
      "offset_points" +
      "absorbed_deficit_points"
    )
  );

CREATE INDEX "loyalty_point_buckets_tenant_id_cafe_id_loyalty_account_id_idx"
  ON "loyalty_point_buckets"("tenant_id", "cafe_id", "loyalty_account_id");

-- CreateTable: loyalty_point_allocations
CREATE TABLE "loyalty_point_allocations" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "cafe_id" UUID NOT NULL,
    "loyalty_account_id" UUID NOT NULL,
    "bucket_id" UUID NOT NULL,
    "loyalty_transaction_id" UUID NOT NULL,
    "allocation_type" "LoyaltyAllocationType" NOT NULL,
    "points" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "loyalty_point_allocations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "loyalty_point_allocations_points_positive" CHECK ("points" > 0)
);

CREATE INDEX "loyalty_point_allocations_tenant_id_cafe_id_created_at_idx"
  ON "loyalty_point_allocations"("tenant_id", "cafe_id", "created_at");

CREATE INDEX "loyalty_point_allocations_bucket_id_allocation_type_idx"
  ON "loyalty_point_allocations"("bucket_id", "allocation_type");

CREATE INDEX "loyalty_point_allocations_loyalty_transaction_id_idx"
  ON "loyalty_point_allocations"("loyalty_transaction_id");

CREATE INDEX "loyalty_point_allocations_loyalty_account_id_created_at_idx"
  ON "loyalty_point_allocations"("loyalty_account_id", "created_at");

ALTER TABLE "loyalty_point_allocations"
  ADD CONSTRAINT "loyalty_point_allocations_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "loyalty_point_allocations"
  ADD CONSTRAINT "loyalty_point_allocations_cafe_id_fkey"
  FOREIGN KEY ("cafe_id") REFERENCES "cafes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "loyalty_point_allocations"
  ADD CONSTRAINT "loyalty_point_allocations_loyalty_account_id_fkey"
  FOREIGN KEY ("loyalty_account_id") REFERENCES "loyalty_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "loyalty_point_allocations"
  ADD CONSTRAINT "loyalty_point_allocations_bucket_id_fkey"
  FOREIGN KEY ("bucket_id") REFERENCES "loyalty_point_buckets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "loyalty_point_allocations"
  ADD CONSTRAINT "loyalty_point_allocations_loyalty_transaction_id_fkey"
  FOREIGN KEY ("loyalty_transaction_id") REFERENCES "loyalty_transactions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable: refresh_tokens (safe 3-step backfill for existing rows)
ALTER TABLE "refresh_tokens"
  ADD COLUMN "family_id" UUID,
  ADD COLUMN "replaced_by_token_id" UUID,
  ADD COLUMN "used_at" TIMESTAMP(3);

UPDATE "refresh_tokens"
SET "family_id" = gen_random_uuid()
WHERE "family_id" IS NULL;

ALTER TABLE "refresh_tokens"
  ALTER COLUMN "family_id" SET NOT NULL;

CREATE UNIQUE INDEX "refresh_tokens_replaced_by_token_id_key"
  ON "refresh_tokens"("replaced_by_token_id");

CREATE INDEX "refresh_tokens_family_id_idx"
  ON "refresh_tokens"("family_id");

CREATE INDEX "refresh_tokens_user_id_family_id_revoked_at_idx"
  ON "refresh_tokens"("user_id", "family_id", "revoked_at");

ALTER TABLE "refresh_tokens"
  ADD CONSTRAINT "refresh_tokens_replaced_by_token_id_fkey"
  FOREIGN KEY ("replaced_by_token_id") REFERENCES "refresh_tokens"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateTable: rate_limit_entries
CREATE TABLE "rate_limit_entries" (
    "key" TEXT NOT NULL,
    "total_hits" INTEGER NOT NULL DEFAULT 0,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "blocked_until" TIMESTAMP(3),

    CONSTRAINT "rate_limit_entries_pkey" PRIMARY KEY ("key")
);

CREATE INDEX "rate_limit_entries_expires_at_idx"
  ON "rate_limit_entries"("expires_at");
