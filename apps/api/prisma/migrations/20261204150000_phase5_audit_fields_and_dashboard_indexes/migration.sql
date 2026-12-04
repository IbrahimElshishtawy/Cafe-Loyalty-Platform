-- Phase 5: AuditLog enhancements (actor_role, status) & composite dashboard/analytics indexes
-- Incremental, backward-compatible, zero-downtime safe migration.

ALTER TABLE "audit_logs"
  ADD COLUMN IF NOT EXISTS "actor_role" TEXT,
  ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'SUCCESS';

CREATE INDEX IF NOT EXISTS "audit_logs_action_created_at_idx"
  ON "audit_logs"("action", "created_at");

CREATE INDEX IF NOT EXISTS "audit_logs_status_created_at_idx"
  ON "audit_logs"("status", "created_at");

CREATE INDEX IF NOT EXISTS "audit_logs_created_at_idx"
  ON "audit_logs"("created_at");

CREATE INDEX IF NOT EXISTS "branches_tenant_id_status_idx"
  ON "branches"("tenant_id", "status");

CREATE INDEX IF NOT EXISTS "memberships_tenant_id_cafe_id_joined_at_idx"
  ON "memberships"("tenant_id", "cafe_id", "joined_at");

CREATE INDEX IF NOT EXISTS "memberships_tenant_id_branch_id_joined_at_idx"
  ON "memberships"("tenant_id", "branch_id", "joined_at");

CREATE INDEX IF NOT EXISTS "purchases_tenant_id_branch_id_created_at_idx"
  ON "purchases"("tenant_id", "branch_id", "created_at");

CREATE INDEX IF NOT EXISTS "purchases_tenant_id_status_created_at_idx"
  ON "purchases"("tenant_id", "status", "created_at");

CREATE INDEX IF NOT EXISTS "loyalty_transactions_tenant_id_transaction_type_created_at_idx"
  ON "loyalty_transactions"("tenant_id", "transaction_type", "created_at");

CREATE INDEX IF NOT EXISTS "reward_redemptions_tenant_id_branch_id_redeemed_at_idx"
  ON "reward_redemptions"("tenant_id", "branch_id", "redeemed_at");
