-- CreateEnum
CREATE TYPE "LoyaltyProgramType" AS ENUM ('POINTS_BASED', 'VISITS_BASED', 'SPENDING_BASED');

-- CreateEnum
CREATE TYPE "LoyaltyProgramStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "LoyaltyProgressEventType" AS ENUM ('VISIT_EARNED', 'VISIT_REVERSED', 'VISIT_REDEEMED', 'SPENDING_EARNED', 'SPENDING_REVERSED', 'SPENDING_REDEEMED', 'ADJUSTMENT');

-- CreateEnum
CREATE TYPE "RewardType" AS ENUM ('FREE_ITEM', 'FIXED_DISCOUNT', 'PERCENTAGE_DISCOUNT', 'VOUCHER');

-- DropIndex
DROP INDEX "loyalty_accounts_tenant_id_idx";

-- DropIndex
DROP INDEX "loyalty_transactions_tenant_id_created_at_idx";

-- DropIndex
DROP INDEX "purchases_tenant_id_created_at_idx";

-- DropIndex
DROP INDEX "reward_redemptions_tenant_id_redeemed_at_idx";

-- AlterTable
ALTER TABLE "loyalty_accounts" ADD COLUMN     "cafe_id" UUID NOT NULL,
ADD COLUMN     "customer_id" UUID NOT NULL,
ADD COLUMN     "lifetime_redeemed" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "loyalty_transactions" ADD COLUMN     "cafe_id" UUID NOT NULL,
ADD COLUMN     "customer_id" UUID NOT NULL,
ADD COLUMN     "expires_at" TIMESTAMP(3),
ADD COLUMN     "metadata" JSONB;

-- AlterTable
ALTER TABLE "purchases" ADD COLUMN     "calculation_snapshot" JSONB,
ADD COLUMN     "completed_at" TIMESTAMP(3),
ADD COLUMN     "customer_id" UUID NOT NULL,
ADD COLUMN     "discount_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "gross_amount" DECIMAL(12,2) NOT NULL,
ADD COLUMN     "loyalty_program_id" UUID,
ADD COLUMN     "loyalty_program_type" "LoyaltyProgramType",
ADD COLUMN     "loyalty_program_version" INTEGER,
ADD COLUMN     "net_eligible_amount" DECIMAL(12,2) NOT NULL,
ADD COLUMN     "refund_idempotency_key" TEXT,
ADD COLUMN     "refund_reason" TEXT,
ADD COLUMN     "refunded_at" TIMESTAMP(3),
ADD COLUMN     "refunded_by_id" UUID,
ALTER COLUMN "points_earned" SET DEFAULT 0;

-- AlterTable
ALTER TABLE "reward_redemptions" ADD COLUMN     "cafe_id" UUID NOT NULL,
ADD COLUMN     "customer_id" UUID NOT NULL,
ADD COLUMN     "idempotency_key" TEXT NOT NULL,
ADD COLUMN     "purchase_id" UUID,
ADD COLUMN     "spending_consumed" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "visits_consumed" INTEGER NOT NULL DEFAULT 0,
ALTER COLUMN "points_spent" SET DEFAULT 0;

-- AlterTable
ALTER TABLE "rewards" ADD COLUMN     "configuration" JSONB,
ADD COLUMN     "loyalty_program_id" UUID,
ADD COLUMN     "max_redemptions_per_customer" INTEGER,
ADD COLUMN     "required_spending" DECIMAL(12,2),
ADD COLUMN     "required_visits" INTEGER,
ADD COLUMN     "reward_type" "RewardType" NOT NULL DEFAULT 'FREE_ITEM',
ALTER COLUMN "points_required" SET DEFAULT 0;

-- CreateTable
CREATE TABLE "loyalty_programs" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "cafe_id" UUID NOT NULL,
    "name" TEXT NOT NULL DEFAULT 'Default Loyalty Program',
    "type" "LoyaltyProgramType" NOT NULL,
    "status" "LoyaltyProgramStatus" NOT NULL DEFAULT 'ACTIVE',
    "version" INTEGER NOT NULL DEFAULT 1,
    "configuration" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "loyalty_programs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loyalty_program_versions" (
    "id" UUID NOT NULL,
    "program_id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "cafe_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "type" "LoyaltyProgramType" NOT NULL,
    "configuration" JSONB NOT NULL,
    "changed_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "loyalty_program_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_loyalty_progress" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "cafe_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "qualifying_visits_count" INTEGER NOT NULL DEFAULT 0,
    "lifetime_qualifying_visits" INTEGER NOT NULL DEFAULT 0,
    "qualifying_spending_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "lifetime_qualifying_spending" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "customer_loyalty_progress_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loyalty_progress_events" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "cafe_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "progress_id" UUID NOT NULL,
    "purchase_id" UUID,
    "reward_redemption_id" UUID,
    "event_type" "LoyaltyProgressEventType" NOT NULL,
    "visits_delta" INTEGER NOT NULL DEFAULT 0,
    "spending_delta" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "visits_after" INTEGER NOT NULL,
    "spending_after" DECIMAL(14,2) NOT NULL,
    "description" TEXT,
    "metadata" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "loyalty_progress_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "loyalty_programs_tenant_id_cafe_id_status_idx" ON "loyalty_programs"("tenant_id", "cafe_id", "status");

-- CreateIndex
CREATE INDEX "loyalty_program_versions_tenant_id_cafe_id_created_at_idx" ON "loyalty_program_versions"("tenant_id", "cafe_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "loyalty_program_versions_program_id_version_key" ON "loyalty_program_versions"("program_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "customer_loyalty_progress_membership_id_key" ON "customer_loyalty_progress"("membership_id");

-- CreateIndex
CREATE INDEX "customer_loyalty_progress_tenant_id_cafe_id_idx" ON "customer_loyalty_progress"("tenant_id", "cafe_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_loyalty_progress_cafe_id_customer_id_key" ON "customer_loyalty_progress"("cafe_id", "customer_id");

-- CreateIndex
CREATE INDEX "loyalty_progress_events_tenant_id_cafe_id_created_at_idx" ON "loyalty_progress_events"("tenant_id", "cafe_id", "created_at");

-- CreateIndex
CREATE INDEX "loyalty_progress_events_progress_id_created_at_idx" ON "loyalty_progress_events"("progress_id", "created_at");

-- CreateIndex
CREATE INDEX "loyalty_accounts_tenant_id_cafe_id_idx" ON "loyalty_accounts"("tenant_id", "cafe_id");

-- CreateIndex
CREATE UNIQUE INDEX "loyalty_accounts_cafe_id_customer_id_key" ON "loyalty_accounts"("cafe_id", "customer_id");

-- CreateIndex
CREATE INDEX "loyalty_transactions_tenant_id_cafe_id_created_at_idx" ON "loyalty_transactions"("tenant_id", "cafe_id", "created_at");

-- CreateIndex
CREATE INDEX "loyalty_transactions_customer_id_cafe_id_created_at_idx" ON "loyalty_transactions"("customer_id", "cafe_id", "created_at");

-- CreateIndex
CREATE INDEX "purchases_tenant_id_cafe_id_created_at_idx" ON "purchases"("tenant_id", "cafe_id", "created_at");

-- CreateIndex
CREATE INDEX "purchases_customer_id_cafe_id_created_at_idx" ON "purchases"("customer_id", "cafe_id", "created_at");

-- CreateIndex
CREATE INDEX "reward_redemptions_tenant_id_cafe_id_redeemed_at_idx" ON "reward_redemptions"("tenant_id", "cafe_id", "redeemed_at");

-- CreateIndex
CREATE INDEX "reward_redemptions_customer_id_cafe_id_redeemed_at_idx" ON "reward_redemptions"("customer_id", "cafe_id", "redeemed_at");

-- CreateIndex
CREATE UNIQUE INDEX "reward_redemptions_tenant_id_idempotency_key_key" ON "reward_redemptions"("tenant_id", "idempotency_key");

-- AddForeignKey
ALTER TABLE "loyalty_programs" ADD CONSTRAINT "loyalty_programs_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_programs" ADD CONSTRAINT "loyalty_programs_cafe_id_fkey" FOREIGN KEY ("cafe_id") REFERENCES "cafes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_program_versions" ADD CONSTRAINT "loyalty_program_versions_program_id_fkey" FOREIGN KEY ("program_id") REFERENCES "loyalty_programs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_loyalty_program_id_fkey" FOREIGN KEY ("loyalty_program_id") REFERENCES "loyalty_programs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_accounts" ADD CONSTRAINT "loyalty_accounts_cafe_id_fkey" FOREIGN KEY ("cafe_id") REFERENCES "cafes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_accounts" ADD CONSTRAINT "loyalty_accounts_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_transactions" ADD CONSTRAINT "loyalty_transactions_cafe_id_fkey" FOREIGN KEY ("cafe_id") REFERENCES "cafes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_transactions" ADD CONSTRAINT "loyalty_transactions_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_loyalty_progress" ADD CONSTRAINT "customer_loyalty_progress_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_loyalty_progress" ADD CONSTRAINT "customer_loyalty_progress_cafe_id_fkey" FOREIGN KEY ("cafe_id") REFERENCES "cafes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_loyalty_progress" ADD CONSTRAINT "customer_loyalty_progress_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_loyalty_progress" ADD CONSTRAINT "customer_loyalty_progress_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "memberships"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_progress_events" ADD CONSTRAINT "loyalty_progress_events_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_progress_events" ADD CONSTRAINT "loyalty_progress_events_cafe_id_fkey" FOREIGN KEY ("cafe_id") REFERENCES "cafes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_progress_events" ADD CONSTRAINT "loyalty_progress_events_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_progress_events" ADD CONSTRAINT "loyalty_progress_events_progress_id_fkey" FOREIGN KEY ("progress_id") REFERENCES "customer_loyalty_progress"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_progress_events" ADD CONSTRAINT "loyalty_progress_events_purchase_id_fkey" FOREIGN KEY ("purchase_id") REFERENCES "purchases"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_progress_events" ADD CONSTRAINT "loyalty_progress_events_reward_redemption_id_fkey" FOREIGN KEY ("reward_redemption_id") REFERENCES "reward_redemptions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rewards" ADD CONSTRAINT "rewards_loyalty_program_id_fkey" FOREIGN KEY ("loyalty_program_id") REFERENCES "loyalty_programs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reward_redemptions" ADD CONSTRAINT "reward_redemptions_cafe_id_fkey" FOREIGN KEY ("cafe_id") REFERENCES "cafes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reward_redemptions" ADD CONSTRAINT "reward_redemptions_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reward_redemptions" ADD CONSTRAINT "reward_redemptions_purchase_id_fkey" FOREIGN KEY ("purchase_id") REFERENCES "purchases"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Phase 3 Partial Unique Index: at most ONE ACTIVE loyalty program per cafe
CREATE UNIQUE INDEX "loyalty_programs_one_active_per_cafe"
  ON "loyalty_programs" ("cafe_id")
  WHERE "status" = 'ACTIVE';
