-- DropIndex
DROP INDEX "purchases_tenant_id_idempotency_key_key";

-- DropIndex
DROP INDEX "reward_redemptions_tenant_id_idempotency_key_key";

-- AlterTable
ALTER TABLE "purchases" ADD COLUMN     "request_hash" VARCHAR(64);

-- AlterTable
ALTER TABLE "reward_redemptions" ADD COLUMN     "request_hash" VARCHAR(64);

-- CreateTable
CREATE TABLE "loyalty_point_buckets" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "cafe_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "loyalty_account_id" UUID NOT NULL,
    "earn_transaction_id" UUID NOT NULL,
    "purchase_id" UUID,
    "initial_points" INTEGER NOT NULL,
    "remaining_points" INTEGER NOT NULL,
    "expires_at" TIMESTAMP(3),
    "expired_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "loyalty_point_buckets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "loyalty_point_buckets_earn_transaction_id_key" ON "loyalty_point_buckets"("earn_transaction_id");

-- CreateIndex
CREATE INDEX "loyalty_point_buckets_loyalty_account_id_expires_at_created_idx" ON "loyalty_point_buckets"("loyalty_account_id", "expires_at", "created_at");

-- CreateIndex
CREATE INDEX "loyalty_point_buckets_purchase_id_idx" ON "loyalty_point_buckets"("purchase_id");

-- CreateIndex
CREATE UNIQUE INDEX "purchases_cafe_id_idempotency_key_key" ON "purchases"("cafe_id", "idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "reward_redemptions_cafe_id_idempotency_key_key" ON "reward_redemptions"("cafe_id", "idempotency_key");

-- AddForeignKey
ALTER TABLE "loyalty_point_buckets" ADD CONSTRAINT "loyalty_point_buckets_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_point_buckets" ADD CONSTRAINT "loyalty_point_buckets_cafe_id_fkey" FOREIGN KEY ("cafe_id") REFERENCES "cafes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_point_buckets" ADD CONSTRAINT "loyalty_point_buckets_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_point_buckets" ADD CONSTRAINT "loyalty_point_buckets_loyalty_account_id_fkey" FOREIGN KEY ("loyalty_account_id") REFERENCES "loyalty_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_point_buckets" ADD CONSTRAINT "loyalty_point_buckets_earn_transaction_id_fkey" FOREIGN KEY ("earn_transaction_id") REFERENCES "loyalty_transactions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_point_buckets" ADD CONSTRAINT "loyalty_point_buckets_purchase_id_fkey" FOREIGN KEY ("purchase_id") REFERENCES "purchases"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Phase 3 Remediation: Non-negative bucket check, refund idempotency index, and safe backfill
ALTER TABLE "loyalty_point_buckets"
  ADD CONSTRAINT "loyalty_point_buckets_remaining_non_negative" CHECK ("remaining_points" >= 0);

CREATE UNIQUE INDEX "purchases_cafe_id_refund_idempotency_key_key"
  ON "purchases" ("cafe_id", "refund_idempotency_key")
  WHERE "refund_idempotency_key" IS NOT NULL;

INSERT INTO "loyalty_point_buckets" (
  "id", "tenant_id", "cafe_id", "customer_id", "loyalty_account_id",
  "earn_transaction_id", "purchase_id", "initial_points", "remaining_points",
  "expires_at", "created_at", "updated_at"
)
SELECT
  gen_random_uuid(), lt."tenant_id", lt."cafe_id", lt."customer_id", lt."loyalty_account_id",
  lt."id", lt."purchase_id", lt."points",
  GREATEST(0, LEAST(lt."points", la."points_balance")),
  lt."expires_at", lt."created_at", CURRENT_TIMESTAMP
FROM "loyalty_transactions" lt
JOIN "loyalty_accounts" la ON la."id" = lt."loyalty_account_id"
WHERE lt."transaction_type" = 'EARN' AND lt."points" > 0
ON CONFLICT ("earn_transaction_id") DO NOTHING;
