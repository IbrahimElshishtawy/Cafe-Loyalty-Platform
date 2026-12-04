# Cafe Loyalty Platform — Phase 5 Independent Acceptance Audit Report

**Audit Verdict: `FAIL`** (1 High-severity PostgreSQL analytics timezone bucketing defect `A5-001` verified live against PostgreSQL 16; 0 Critical findings; 0 tenant/branch isolation or privilege-escalation vulnerabilities; all 39 unit tests, 72 E2E tests, 6 Prisma migrations, and API build passed independently.)

---

## 1. Audit Scope & Commit Hash

- **Repository:** `Cafe-Loyalty-Platform` (`/home/ibrahim-elshishtawy/flutter project/Cafe-Loyalty-Platform`)
- **Audited Commit:** `e1ffeb84b278b8de40b61ee51f06c38223bfe7a2` (`HEAD -> main`, `origin/main`)
- **Audit Mode:** Strict READ-ONLY inspection and live PostgreSQL 16 verification (zero modifications to source code, tests, schema, migrations, or database records).
- **Database Environment:** PostgreSQL 16 (`cafe_loyalty_db` on `localhost:5433`, Prisma v6.19.3).

---

## 2. Working-Tree Status

```text
On branch main
Your branch is up to date with 'origin/main'.
nothing to commit, working tree clean
```

*(Only this report file `docs/PHASE_5_INDEPENDENT_ACCEPTANCE_REPORT.md` is created by the audit.)*

---

## 3. Files Inspected

### Phase 5 Implementation Files
- `apps/api/src/common/authorization/permissions.ts`
- `apps/api/src/common/guards/permissions.guard.ts`
- `apps/api/src/common/guards/roles.guard.ts`
- `apps/api/src/common/guards/tenant-isolation.guard.ts`
- `apps/api/src/common/services/authorization-policy.service.ts`
- `apps/api/src/common/services/staff-authorization.service.ts`
- `apps/api/src/common/utilities/date-range.util.ts`
- `apps/api/src/common/utilities/money.util.ts`
- `apps/api/src/database/database.module.ts`
- `apps/api/src/app.module.ts`
- `apps/api/src/modules/audit/audit.service.ts`
- `apps/api/src/modules/platform-admin/platform-admin.controller.ts`
- `apps/api/src/modules/platform-admin/platform-admin.service.ts`
- `apps/api/src/modules/platform-admin/dto/platform-admin.dto.ts`
- `apps/api/src/modules/platform-admin/platform-admin.module.ts`
- `apps/api/src/modules/dashboard/dashboard.controller.ts`
- `apps/api/src/modules/dashboard/manager-dashboard.controller.ts`
- `apps/api/src/modules/dashboard/dashboard.service.ts`
- `apps/api/src/modules/dashboard/dto/dashboard.dto.ts`
- `apps/api/src/modules/dashboard/dashboard.module.ts`

### Schema, Migrations & Tests
- `apps/api/prisma/schema.prisma`
- `apps/api/prisma/migrations/20261204150000_phase5_audit_fields_and_dashboard_indexes/migration.sql`
- `apps/api/src/common/services/authorization-policy.service.spec.ts`
- `apps/api/src/common/utilities/date-range.util.spec.ts`
- `apps/api/src/modules/audit/audit.service.spec.ts`
- `apps/api/src/modules/platform-admin/platform-admin.service.spec.ts`
- `apps/api/test/phase5-platform-dashboard.e2e-spec.ts`

### Documentation & Frontend
- `docs/PHASE_5_IMPLEMENTATION_PLAN.md`
- `docs/PHASE_5_PERMISSION_MATRIX.md`
- `docs/PHASE_5_IMPLEMENTATION_REPORT.md`
- `apps/web/src/services/api.ts`
- `apps/web/src/app/dashboard/page.tsx`

---

## 4. Database & Migration Verification

- **`npx prisma validate`:** PASS (exit 0).
- **`npx prisma migrate status`:** PASS — 6/6 migrations applied (`20261204150000_phase5_audit_fields_and_dashboard_indexes` applied, database schema up to date).
- **Live `audit_logs` Schema:** Verified `actor_role` (`text`, nullable) and `status` (`text`, `NOT NULL`, default `'SUCCESS'`) exist in PostgreSQL.
- **Live Phase 5 Indexes:** All 10 new indexes verified in `pg_indexes`:
  - `audit_logs`: `audit_logs_action_created_at_idx`, `audit_logs_status_created_at_idx`, `audit_logs_created_at_idx`
  - `branches`: `branches_tenant_id_status_idx`
  - `memberships`: `memberships_tenant_id_cafe_id_joined_at_idx`, `memberships_tenant_id_branch_id_joined_at_idx`
  - `purchases`: `purchases_tenant_id_branch_id_created_at_idx`, `purchases_tenant_id_status_created_at_idx`
  - `loyalty_transactions`: `loyalty_transactions_tenant_id_transaction_type_created_at_idx`
  - `reward_redemptions`: `reward_redemptions_tenant_id_branch_id_redeemed_at_idx`
- **Phase 4.8 Accounting & Security Constraints:** Verified completely intact in `pg_constraint`:
  - `loyalty_point_buckets_disposition_balance` (`CHECK`)
  - `loyalty_point_buckets_counters_non_negative` (`CHECK`)
  - `loyalty_point_buckets_remaining_non_negative` (`CHECK`)
  - `loyalty_point_allocations_points_positive` (`CHECK (points > 0)`)
  - `loyalty_accounts_outstanding_deficit_non_negative` (`CHECK (outstanding_deficit >= 0)`)
  - `refresh_tokens_replaced_by_token_id_fkey` (`FK`)
- **Non-Destructive:** Migration contains only `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` and `CREATE INDEX IF NOT EXISTS`. Zero schema drift.

---

## 5. Authorization Findings

- **Guard Chain:** Global `ThrottlerGuard` -> `CsrfGuard` -> `JwtAuthGuard` runs on every route.
  - `PlatformAdminController`: `@UseGuards(RolesGuard, PermissionsGuard)` + `@PlatformRoles(PlatformRole.SUPER_ADMIN)` + per-route `@RequirePermissions(Permission.PLATFORM_*)`.
  - `DashboardController`: `@UseGuards(TenantIsolationGuard, RolesGuard, PermissionsGuard)` + `@TenantRoles(TenantRole.OWNER)` + per-route `@RequirePermissions(Permission.OWNER_*)`.
  - `ManagerDashboardController`: `@UseGuards(TenantIsolationGuard, RolesGuard, PermissionsGuard)` + `@TenantRoles(TenantRole.OWNER, TenantRole.MANAGER)` + per-route `@RequirePermissions(Permission.MANAGER_*)`.
- **Privilege Escalation:** Verified that `PlatformRole.USER` (Owner, Manager, Cashier, Customer) cannot access `/api/v1/platform-admin/*` (`403`), Managers and Cashiers cannot access `/api/v1/dashboard/*` (`403`), and Cashiers cannot access `/api/v1/manager/*` (`403`).
- **Branch Reassignment Prevention:** `UpdateBranchStatusDto` only whitelists `status` and `reason`; global `ValidationPipe({ forbidNonWhitelisted: true })` rejects `tenantId` or `cafeId` payloads with `400 Bad Request`, and `updateBranchStatus` only writes `{ status: dto.status }`.
- **No Critical or High authorization vulnerabilities found.**

---

## 6. Tenant Isolation Findings

- `TenantIsolationGuard` validates `x-tenant-id` UUID, verifies `tenant.status IN (ACTIVE, TRIAL)` and `tenantMember.status === ACTIVE`, and derives `request.tenantId`, `request.tenantRole`, and `request.staffBranchId` exclusively from PostgreSQL.
- `AuthorizationPolicyService.resolveOwnerScope` validates optional `cafeId` and `branchId` against `tenantId` before any aggregation (`404` on mismatch).
- Every `DashboardService` Prisma query and raw SQL query explicitly filters by `tenant_id = $tenantId::uuid`.
- Adversarial E2E tests confirm `X-Tenant-Id` substitution (`403`), cross-tenant `cafeId` substitution (`404`), cross-tenant `branchId` substitution (`404`), and zero cross-tenant leakage in `/api/v1/dashboard/activity`.
- **No tenant isolation vulnerabilities found.**

---

## 7. Branch Isolation Findings

- `AuthorizationPolicyService.resolveManagerScope` enforces:
  - `CASHIER` -> always `403`.
  - Branch-assigned `MANAGER` (`staffBranchId != null`) -> if `requestedBranchId && requestedBranchId !== staffBranchId`, immediately throws `403`; otherwise locks scope to `staffBranchId`.
  - Tenant-wide `MANAGER` (`staffBranchId == null`) / `OWNER` / `SUPER_ADMIN` -> optional `requestedBranchId` validated against `tenantId`.
- Adversarial E2E tests confirm branch-assigned managers see only their assigned branch's revenue/purchases/activity and receive `403` when requesting sibling or foreign branches.
- **No branch isolation vulnerabilities found.**

---

## 8. Dashboard Calculation Verification

- **Overview KPIs (`getOwnerOverview`):** Authoritative sums from `purchases` (`COMPLETED` vs `REFUNDED`) and `loyalty_transactions` (`EARN` vs `REDEEM`) match live PostgreSQL records accurately; expired points are not counted as redeemed.
- **HIGH DEFECT FOUND (`A5-001`):** In `DashboardService.computeScopedAnalytics`, raw PostgreSQL `date_trunc` queries apply `AT TIME ZONE ${range.timezone}` directly to `timestamp without time zone` columns (`purchases.created_at`, `memberships.joined_at`, `loyalty_transactions.created_at`, `reward_redemptions.redeemed_at`). In PostgreSQL, `timestamp without time zone AT TIME ZONE 'tz'` interprets the timestamp as *already* in `'tz'` and converts to UTC (opposite direction!). Verified live on PostgreSQL 16: `2026-01-14 23:00:00` UTC (which is `2026-01-15 01:00:00` in `Africa/Cairo`) is bucketed into `'2026-01-14'` instead of `'2026-01-15'`, contradicting the `[startUtc, endUtc)` `WHERE` filter and placing records outside the requested `fromDate..toDate` range.
- **MEDIUM DEFECT FOUND (`A5-002`):** `computeScopedAnalytics` sums monetary bucket revenues via `BigInt(Math.round(Number(revStr) * 100))` instead of exact `toMinorUnits()` from `money.util.ts`.
- **MEDIUM DEFECT FOUND (`A5-003`):** `listAuditLogs`, `getOwnerActivity`, and `getManagerActivity` use `lte: new Date(query.to)`, which truncates date-only `YYYY-MM-DD` strings to `00:00:00.000Z`, excluding the final day's records, and do not reject `from > to`.

---

## 9. Audit Logging Verification

- `AuditService.logInTx()` writes audit entries inside the same Prisma `$transaction` as `createTenant`, `updateTenant`, `updateTenantStatus`, `updateCafe`, `updateCafeStatus`, and `updateBranchStatus`, ensuring transactional consistency.
- `sanitizeAuditMetadata()` recursively redacts keys matching `/password|passwd|secret|token|authorization|cookie|hash|credential|apikey|api_key|privatekey|private_key|qr_?payload/i` with depth limit 6.
- No update or delete endpoints exist on `audit_logs`; tenant users cannot access `/api/v1/platform-admin/audit-logs`.
- **LOW DEFECT FOUND (`A5-005`):** Failed/rejected admin operations do not write `status: 'FAILURE'` audit entries.

---

## 10. Performance Findings

- Dashboard KPIs, analytics trends, branch comparisons, loyalty program comparisons, and cashier metrics all use database-level aggregations (`aggregate`, `groupBy`, parameterized `$queryRaw`), avoiding in-memory full-table loads and N+1 loops.
- **MEDIUM DEFECT FOUND (`A5-004`):** `PlatformAdminService.getTenantDetails` loads nested `cafes` and `branches` without a `take` cap.
- Concurrency/load scaling under large multi-million-row datasets was **NOT VERIFIED** empirically (no load test in suite; index definitions verified in PostgreSQL).

---

## 11. Unit & E2E Test Results (Independently Executed)

- **Skipped/Disabled/Focused Test Scan:** `0` matches across `apps/api/src/` and `apps/api/test/`.
- **Unit Tests (`cd apps/api && npm test`):** Exit `0` — **9/9 suites, 39/39 tests PASS** (`15.641 s`).
- **API Production Build (`cd apps/api && npm run build`):** Exit `0` (`nest build`).
- **Full E2E Regression (`cd apps/api && npm run test:e2e`):** Exit `0` — **8/8 suites, 72/72 tests PASS** (`121.923 s`):
  - `phase1.e2e-spec.ts`: PASS
  - `phase2.e2e-spec.ts`: PASS
  - `phase3.e2e-spec.ts`: PASS
  - `phase3-remediation.e2e-spec.ts`: PASS
  - `phase4-remediation.e2e-spec.ts`: PASS
  - `phase4-6-remediation.e2e-spec.ts`: PASS
  - `phase4-8-verification.e2e-spec.ts`: PASS
  - `phase5-platform-dashboard.e2e-spec.ts`: PASS (12/12 tests)
- **Test Strength Assessment:** Adversarial cross-tenant and cross-branch tests assert both HTTP status codes and returned payload metrics/branch IDs. However, test coverage gaps (`A5-006`) allowed `A5-001` to pass undetected because no E2E test used midnight-adjacent UTC timestamps in a non-UTC timezone.

---

## 12. Frontend Integration Status

- **Backend APIs:** Implemented and documented via Swagger OpenAPI.
- **Frontend (`apps/web`):** **Not integrated** with Phase 5 endpoints. `grep` across `apps/web/src/` confirms zero calls to `/platform-admin/*`, `/dashboard/overview`, `/dashboard/analytics`, `/dashboard/branches`, `/dashboard/activity`, or `/manager/*`. `apps/web/src/app/dashboard/page.tsx` continues to aggregate via legacy `/visits/stats/cafe/:id`, `/memberships/cafe/:id`, `/purchases/cafe/:id`, and `/rewards/cafe/:id` calls.
- **Contract Compatibility:** Response shapes (`{ data, meta }` pagination, ISO timestamps, decimal string monetary amounts, `X-Tenant-Id` header, cookie + CSRF auth) are compatible with `apps/web/src/services/api.ts`.

---

## 13. Critical Findings

None.

---

## 14. High Findings

### `A5-001` — PostgreSQL `AT TIME ZONE` Direction Inversion on `timestamp without time zone` Columns
- **Severity:** **HIGH**
- **Location:** `apps/api/src/modules/dashboard/dashboard.service.ts` lines 651, 667, 681, 699, 713 (`computeScopedAnalytics`)
- **Technical Explanation:** Prisma maps `DateTime` columns to PostgreSQL `timestamp without time zone` (verified via `information_schema.columns` on `purchases.created_at`, `memberships.joined_at`, `loyalty_transactions.created_at`, `reward_redemptions.redeemed_at`). Applying `col AT TIME ZONE $tz` directly to a `timestamp without time zone` interprets the UTC value as if it were already in `$tz` and shifts it in the opposite direction to `timestamptz`.
- **Evidence (Live PostgreSQL 16):**
  ```sql
  SELECT
    to_char(date_trunc('day', TIMESTAMP '2026-01-14 23:00:00' AT TIME ZONE 'Africa/Cairo'), 'YYYY-MM-DD') AS current_query_bucket,
    to_char(date_trunc('day', (TIMESTAMP '2026-01-14 23:00:00' AT TIME ZONE 'UTC') AT TIME ZONE 'Africa/Cairo'), 'YYYY-MM-DD') AS correct_cairo_bucket;
  -- Result: current_query_bucket = '2026-01-14' (WRONG), correct_cairo_bucket = '2026-01-15' (CORRECT)
  ```
- **Actual Impact:** For any non-UTC timezone (e.g., `Africa/Cairo` UTC+2/+3, `Asia/Riyadh` UTC+3, `America/New_York` UTC-5/-4), records occurring near local midnight are mis-bucketed into the wrong day/week/month — including buckets outside the requested `fromDate..toDate` range despite matching the `[startUtc, endUtc)` `WHERE` filter.
- **Recommended Remediation:** Replace `col AT TIME ZONE ${range.timezone}` with `(col AT TIME ZONE 'UTC') AT TIME ZONE ${range.timezone}` across all 5 raw queries in `computeScopedAnalytics`, and add a PostgreSQL E2E test inserting midnight-adjacent UTC timestamps queried under `Africa/Cairo` and `America/New_York`.

---

## 15. Medium Findings

### `A5-002` — IEEE-754 `Number` Conversion in Analytics Revenue Summation
- **Severity:** **MEDIUM**
- **Location:** `apps/api/src/modules/dashboard/dashboard.service.ts` lines 32–36, 726–727; `apps/api/src/modules/platform-admin/platform-admin.service.ts` lines 38–42
- **Technical Explanation:** `BigInt(Math.round(Number(revStr) * 100))` and `Number(value).toFixed(2)` route monetary strings through IEEE-754 floating-point instead of the codebase's exact `toMinorUnits` / `fromMinorUnits` (`money.util.ts`).
- **Actual Impact:** Precision risk on very large aggregated sums and inconsistency with Phase 4.8 BigInt monetary standards.
- **Recommended Remediation:** Import and use `toMinorUnits` and `fromMinorUnits` from `apps/api/src/common/utilities/money.util.ts`.

### `A5-003` — Date-Only `to` Parameter Truncates Final Day & Missing `from <= to` Validation on Activity/Audit Endpoints
- **Severity:** **MEDIUM**
- **Location:** `apps/api/src/modules/platform-admin/platform-admin.service.ts` lines 747–755; `apps/api/src/modules/dashboard/dashboard.service.ts` lines 441–446, 610–615
- **Technical Explanation:** `new Date('2026-12-04')` yields `2026-12-04T00:00:00.000Z`, so `lte: new Date(query.to)` silently drops all activity/audit records created on the `to` calendar date after midnight. Reversed `from > to` ranges are also accepted silently.
- **Actual Impact:** Missing final-day records when clients filter audit/activity logs using `YYYY-MM-DD` dates.
- **Recommended Remediation:** Normalize date-only `to` inputs to exclusive next-day midnight (`lt: nextDayMidnightUtc`) and validate `from <= to`.

### `A5-004` — Unbounded Nested `cafes` and `branches` Queries in `PlatformAdminService.getTenantDetails`
- **Severity:** **MEDIUM**
- **Location:** `apps/api/src/modules/platform-admin/platform-admin.service.ts` lines 169–215
- **Technical Explanation:** Nested `cafes` and `branches` relations are fetched without `take` limits.
- **Actual Impact:** Large enterprise tenants with many cafes/branches could produce oversized response payloads and high memory allocation.
- **Recommended Remediation:** Add a bounded `take` cap (e.g., 50) on nested previews and rely on paginated `/platform-admin/cafes` and `/platform-admin/branches` for full enumeration.

---

## 16. Low Findings

### `A5-005` — Failed Administrative Operations Not Recorded with `status: 'FAILURE'`
- **Severity:** **LOW**
- **Location:** `apps/api/src/modules/platform-admin/platform-admin.service.ts` (mutation methods)
- **Technical Explanation:** `AuditLog.status` supports `'FAILURE'`, but `PlatformAdminService` only logs `'SUCCESS'` inside committed transactions.
- **Actual Impact:** Rejected administrative mutation attempts (e.g., invalid status, conflict) are not visible in the audit trail.
- **Recommended Remediation:** Emit `status: 'FAILURE'` audit logs via `auditService.log()` on rejected sensitive admin mutations where appropriate.

### `A5-006` — E2E Coverage Gaps & Minor Code Hygiene
- **Severity:** **LOW**
- **Location:** `apps/api/test/phase5-platform-dashboard.e2e-spec.ts`; `apps/api/src/modules/dashboard/dashboard.service.ts` lines 647, 717
- **Technical Explanation:** Phase 5 E2E does not cover `POST /platform-admin/tenants`, `PATCH /platform-admin/tenants/:tenantId`, `PATCH /platform-admin/cafes/:cafeId`, `GET /platform-admin/tenants/:tenantId/activity`, `weekly`/`monthly`/`custom` periods, or midnight timezone boundary tests. `dashboard.service.ts` contains unused `branchJoinSql` (`void branchJoinSql;`).
- **Actual Impact:** Reduced regression protection on untested routes and timezone edge cases.
- **Recommended Remediation:** Add E2E tests for remaining admin routes and timezone midnight boundaries; remove dead `branchJoinSql`.

---

## 17. Non-Blocking Recommendations

1. Add a `WeakSet` cycle guard in `sanitizeAuditMetadata` (`apps/api/src/modules/audit/audit.service.ts`) in addition to the `depth > 6` cap.
2. When integrating `apps/web` in the next phase, replace the 4-request fan-out in `apps/web/src/app/dashboard/page.tsx` with `/api/v1/dashboard/overview` (for owners) and `/api/v1/manager/dashboard` (for managers).
3. Consider adding a `branch_id` column (nullable FK) to `loyalty_transactions` in a future phase if single-branch `EXPIRE`/`ADJUSTMENT` attribution is needed in branch analytics.

---

## 18. Final Acceptance Verdict

**`FAIL`**

**Rationale:** Although authorization, tenant isolation, branch isolation, audit transactionality, Prisma migrations, Phase 4.8 accounting constraints, unit tests (39/39), and full E2E regression tests (72/72) all independently verified clean with **zero Critical or security findings**, live PostgreSQL 16 verification uncovered a **High-severity analytics correctness bug (`A5-001`)** where `date_trunc(..., col AT TIME ZONE $tz)` on `timestamp without time zone` columns shifts non-UTC buckets in the wrong direction around midnight. Remediate `A5-001` (and ideally `A5-002` / `A5-003`) with a midnight-boundary PostgreSQL E2E test before approving Phase 5 and starting Phase 6.
