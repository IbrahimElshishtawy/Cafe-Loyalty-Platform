-- CreateEnum
CREATE TYPE "VisitChallengeStatus" AS ENUM ('ACTIVE', 'CONSUMED', 'EXPIRED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "VisitPassStatus" AS ENUM ('ISSUED', 'CONSUMED', 'EXPIRED', 'REVOKED');

-- CreateEnum
CREATE TYPE "VisitVerificationMethod" AS ENUM ('GPS', 'CASHIER_FALLBACK', 'MANUAL_STAFF');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "VisitSource" ADD VALUE 'GPS_SELF_CHECKIN';
ALTER TYPE "VisitSource" ADD VALUE 'CASHIER_FALLBACK';

-- AlterTable
ALTER TABLE "branches" ADD COLUMN     "checkin_challenge_ttl_seconds" INTEGER NOT NULL DEFAULT 120,
ADD COLUMN     "checkin_max_accuracy_meters" INTEGER NOT NULL DEFAULT 50,
ADD COLUMN     "checkin_max_location_age_seconds" INTEGER NOT NULL DEFAULT 15,
ADD COLUMN     "checkin_radius_meters" INTEGER NOT NULL DEFAULT 50,
ADD COLUMN     "public_code" TEXT;

-- AlterTable
ALTER TABLE "cafes" ADD COLUMN     "public_code" TEXT;

-- AlterTable
ALTER TABLE "customer_visits" ADD COLUMN     "challenge_id" UUID,
ADD COLUMN     "idempotency_key" TEXT,
ADD COLUMN     "loyalty_program_id" UUID,
ADD COLUMN     "loyalty_program_version" INTEGER,
ADD COLUMN     "points_awarded" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "request_hash" VARCHAR(64),
ADD COLUMN     "verification_method" "VisitVerificationMethod",
ADD COLUMN     "visit_pass_id" UUID;

-- AlterTable
ALTER TABLE "loyalty_point_buckets" ADD COLUMN     "visit_id" UUID;

-- AlterTable
ALTER TABLE "loyalty_progress_events" ADD COLUMN     "visit_id" UUID;

-- AlterTable
ALTER TABLE "loyalty_transactions" ADD COLUMN     "visit_id" UUID;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "is_anonymous" BOOLEAN NOT NULL DEFAULT false,
ALTER COLUMN "password_hash" DROP NOT NULL;

-- CreateTable
CREATE TABLE "anonymous_sessions" (
    "id" UUID NOT NULL,
    "customer_id" UUID,
    "pending_display_name" TEXT,
    "family_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "replaced_by_session_id" UUID,
    "idempotency_key" TEXT,
    "ip_address" TEXT,
    "user_agent" TEXT,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "last_rotated_at" TIMESTAMP(3),
    "used_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "anonymous_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "visit_challenges" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "cafe_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "customer_id" UUID,
    "fallback_code_hash" TEXT,
    "fallback_expires_at" TIMESTAMP(3),
    "status" "VisitChallengeStatus" NOT NULL DEFAULT 'ACTIVE',
    "expires_at" TIMESTAMP(3) NOT NULL,
    "consumed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "visit_challenges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "visit_passes" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "cafe_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "challenge_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "customer_id" UUID,
    "issued_by_cashier_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "status" "VisitPassStatus" NOT NULL DEFAULT 'ISSUED',
    "expires_at" TIMESTAMP(3) NOT NULL,
    "consumed_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "visit_passes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "anonymous_sessions_token_hash_key" ON "anonymous_sessions"("token_hash");

-- CreateIndex
CREATE UNIQUE INDEX "anonymous_sessions_replaced_by_session_id_key" ON "anonymous_sessions"("replaced_by_session_id");

-- CreateIndex
CREATE UNIQUE INDEX "anonymous_sessions_idempotency_key_key" ON "anonymous_sessions"("idempotency_key");

-- CreateIndex
CREATE INDEX "anonymous_sessions_customer_id_idx" ON "anonymous_sessions"("customer_id");

-- CreateIndex
CREATE INDEX "anonymous_sessions_family_id_idx" ON "anonymous_sessions"("family_id");

-- CreateIndex
CREATE INDEX "anonymous_sessions_expires_at_idx" ON "anonymous_sessions"("expires_at");

-- CreateIndex
CREATE INDEX "anonymous_sessions_customer_id_revoked_at_idx" ON "anonymous_sessions"("customer_id", "revoked_at");

-- CreateIndex
CREATE UNIQUE INDEX "visit_challenges_fallback_code_hash_key" ON "visit_challenges"("fallback_code_hash");

-- CreateIndex
CREATE INDEX "visit_challenges_session_id_branch_id_status_idx" ON "visit_challenges"("session_id", "branch_id", "status");

-- CreateIndex
CREATE INDEX "visit_challenges_tenant_id_branch_id_status_idx" ON "visit_challenges"("tenant_id", "branch_id", "status");

-- CreateIndex
CREATE INDEX "visit_challenges_expires_at_idx" ON "visit_challenges"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "visit_passes_challenge_id_key" ON "visit_passes"("challenge_id");

-- CreateIndex
CREATE UNIQUE INDEX "visit_passes_token_hash_key" ON "visit_passes"("token_hash");

-- CreateIndex
CREATE INDEX "visit_passes_tenant_id_branch_id_issued_by_cashier_id_creat_idx" ON "visit_passes"("tenant_id", "branch_id", "issued_by_cashier_id", "created_at");

-- CreateIndex
CREATE INDEX "visit_passes_session_id_status_idx" ON "visit_passes"("session_id", "status");

-- CreateIndex
CREATE INDEX "visit_passes_expires_at_idx" ON "visit_passes"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "branches_public_code_key" ON "branches"("public_code");

-- CreateIndex
CREATE UNIQUE INDEX "cafes_public_code_key" ON "cafes"("public_code");

-- CreateIndex
CREATE UNIQUE INDEX "customer_visits_challenge_id_key" ON "customer_visits"("challenge_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_visits_visit_pass_id_key" ON "customer_visits"("visit_pass_id");

-- CreateIndex
CREATE UNIQUE INDEX "customer_visits_cafe_id_idempotency_key_key" ON "customer_visits"("cafe_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "loyalty_point_buckets_visit_id_idx" ON "loyalty_point_buckets"("visit_id");

-- CreateIndex
CREATE INDEX "loyalty_progress_events_visit_id_idx" ON "loyalty_progress_events"("visit_id");

-- CreateIndex
CREATE INDEX "loyalty_transactions_visit_id_idx" ON "loyalty_transactions"("visit_id");

-- AddForeignKey
ALTER TABLE "customer_visits" ADD CONSTRAINT "customer_visits_challenge_id_fkey" FOREIGN KEY ("challenge_id") REFERENCES "visit_challenges"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_visits" ADD CONSTRAINT "customer_visits_visit_pass_id_fkey" FOREIGN KEY ("visit_pass_id") REFERENCES "visit_passes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_transactions" ADD CONSTRAINT "loyalty_transactions_visit_id_fkey" FOREIGN KEY ("visit_id") REFERENCES "customer_visits"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_point_buckets" ADD CONSTRAINT "loyalty_point_buckets_visit_id_fkey" FOREIGN KEY ("visit_id") REFERENCES "customer_visits"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loyalty_progress_events" ADD CONSTRAINT "loyalty_progress_events_visit_id_fkey" FOREIGN KEY ("visit_id") REFERENCES "customer_visits"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anonymous_sessions" ADD CONSTRAINT "anonymous_sessions_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anonymous_sessions" ADD CONSTRAINT "anonymous_sessions_replaced_by_session_id_fkey" FOREIGN KEY ("replaced_by_session_id") REFERENCES "anonymous_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visit_challenges" ADD CONSTRAINT "visit_challenges_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visit_challenges" ADD CONSTRAINT "visit_challenges_cafe_id_fkey" FOREIGN KEY ("cafe_id") REFERENCES "cafes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visit_challenges" ADD CONSTRAINT "visit_challenges_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visit_challenges" ADD CONSTRAINT "visit_challenges_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "anonymous_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visit_challenges" ADD CONSTRAINT "visit_challenges_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visit_passes" ADD CONSTRAINT "visit_passes_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visit_passes" ADD CONSTRAINT "visit_passes_cafe_id_fkey" FOREIGN KEY ("cafe_id") REFERENCES "cafes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visit_passes" ADD CONSTRAINT "visit_passes_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visit_passes" ADD CONSTRAINT "visit_passes_challenge_id_fkey" FOREIGN KEY ("challenge_id") REFERENCES "visit_challenges"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visit_passes" ADD CONSTRAINT "visit_passes_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "anonymous_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visit_passes" ADD CONSTRAINT "visit_passes_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visit_passes" ADD CONSTRAINT "visit_passes_issued_by_cashier_id_fkey" FOREIGN KEY ("issued_by_cashier_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Backfill opaque non-secret public codes for existing cafes and branches
UPDATE "cafes"
SET "public_code" = 'cf_' || substr(md5("id"::text || "created_at"::text), 1, 12)
WHERE "public_code" IS NULL;

UPDATE "branches"
SET "public_code" = 'br_' || substr(md5("id"::text || "created_at"::text), 1, 12)
WHERE "public_code" IS NULL;
