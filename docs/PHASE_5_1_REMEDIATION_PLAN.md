# Cafe Loyalty Platform — Phase 5.1 Independent Audit Remediation Plan

## 1. Inspection Summary

Before modifying any source code, the independent acceptance report (`docs/PHASE_5_INDEPENDENT_ACCEPTANCE_REPORT.md`), Prisma schema, live PostgreSQL 16 database metadata, utilities, services, controllers, DTOs, and E2E tests were inspected.

### Verified Database & Timestamp Storage Convention
Live inspection against PostgreSQL 16 (`cafe_loyalty_db` on `localhost:5433`, session `TimeZone = 'UTC'`):
- `purchases.created_at`: `timestamp without time zone`
- `memberships.joined_at`: `timestamp without time zone`
- `loyalty_transactions.created_at`: `timestamp without time zone`
- `reward_redemptions.redeemed_at`: `timestamp without time zone`
- `customer_visits.confirmed_at`: `timestamp without time zone`
- `audit_logs.created_at`: `timestamp without time zone`

Prisma maps `DateTime` fields to PostgreSQL `timestamp without time zone` and stores UTC wall-clock instants. Consequently:
- `col AT TIME ZONE $tz` on a `timestamp without time zone` interprets `col` as already being in `$tz` and shifts it to `timestamptz` in the **opposite** direction.
- `(col AT TIME ZONE 'UTC') AT TIME ZONE $tz` first declares the stored wall-clock value as UTC (`timestamptz`), then converts it to local wall-clock time in `$tz` (`timestamp without time zone`), which `date_trunc($granularity, ...)` then truncates accurately.

Live PostgreSQL 16 verification confirmed:
- `TIMESTAMP '2026-01-14 23:00:00'` with `(col AT TIME ZONE 'UTC') AT TIME ZONE 'Africa/Cairo'` -> `'2026-01-15'` (previously `'2026-01-14'`).
- `TIMESTAMP '2026-01-14 21:00:00'` with `(col AT TIME ZONE 'UTC') AT TIME ZONE 'Africa/Cairo'` -> `'2026-01-14'`.

### Git Working Tree Baseline
- Base commit: `e1ffeb84b278b8de40b61ee51f06c38223bfe7a2` (`main`).
- Untracked audit report `docs/PHASE_5_INDEPENDENT_ACCEPTANCE_REPORT.md` preserved untouched.
- Zero schema or migration changes required; all Phase 4.8 accounting constraints and Phase 5 indexes remain untouched.

---

## 2. Remediation Strategy by Finding

### A5-001 (HIGH) — Fix Timezone Analytics Bucketing
- **Affected file:** `apps/api/src/modules/dashboard/dashboard.service.ts` (`computeScopedAnalytics`, 5 raw SQL queries).
- **Strategy:**
  - Update all 5 `date_trunc` expressions (`purchases.created_at`, `memberships.joined_at`, `loyalty_transactions.created_at` both branch-scoped and tenant/cafe-scoped, `reward_redemptions.redeemed_at`) to:
    `to_char(date_trunc(${range.granularity}, (<col> AT TIME ZONE 'UTC') AT TIME ZONE ${range.timezone}), 'YYYY-MM-DD')`
  - Preserve existing index-friendly `WHERE <col> >= ${range.startUtc} AND <col> < ${range.endUtc}` half-open UTC filtering.
  - Keep `range.timezone` validated via `validateTimezone()` and bound via Prisma parameterized SQL.
  - Do not alter stored timestamps or database columns.
- **Regression tests (PostgreSQL 16 E2E):**
  - `2026-01-14 23:00:00 UTC` -> `2026-01-15` in `Africa/Cairo`.
  - `2026-01-14 21:00:00 UTC` -> `2026-01-14` in `Africa/Cairo`.
  - Exact local day start (`2026-01-14 22:00:00 UTC`) included in `2026-01-15`.
  - Immediately before local day boundary (`2026-01-14 21:59:59.999 UTC`) grouped in `2026-01-14`.
  - Exact exclusive end boundary (`2026-01-15 22:00:00 UTC`) excluded from `2026-01-15`.
  - Multiple events around midnight across purchases, memberships, loyalty transactions, and redemptions.
  - `UTC` timezone grouping matches UTC calendar days.
  - Weekly and monthly aggregations apply identical timezone conversion semantics across week/month boundaries.

### A5-002 (MEDIUM) — Exact Financial Analytics
- **Affected files:**
  - `apps/api/src/common/utilities/money.util.ts`
  - `apps/api/src/modules/dashboard/dashboard.service.ts`
  - `apps/api/src/modules/platform-admin/platform-admin.service.ts`
- **Strategy:**
  - Add `formatMoney()` helper in `money.util.ts` backed strictly by `fromMinorUnits(toMinorUnits(value))` (zero IEEE-754 `Number` conversion).
  - Replace `BigInt(Math.round(Number(revStr) * 100))` and local `formatCents` in `DashboardService.computeScopedAnalytics` with `toMinorUnits()` and `fromMinorUnits()`.
  - Replace local `formatDecimal()` (which fell back to `Number(value).toFixed(2)`) in both `DashboardService` and `PlatformAdminService` with `formatMoney()`.
  - Preserve exact `"0.00"` string JSON contract and Phase 4.8 BigInt minor-unit invariants.
- **Regression tests (Unit + PostgreSQL E2E):**
  - Two-decimal values and sums that expose IEEE-754 drift (`0.10 + 0.20`, `19.99 * 3`, `100.14 + 200.28 + 300.42`).
  - Large monetary values exceeding safe integer cents if multiplied in float.
  - Zero revenue, refund separation, negative adjustments, and JSON serialization.

### A5-003 (MEDIUM) — Date-Only Filters and Range Validation
- **Affected files:**
  - `apps/api/src/common/utilities/date-range.util.ts`
  - `apps/api/src/modules/platform-admin/dto/platform-admin.dto.ts`
  - `apps/api/src/modules/platform-admin/platform-admin.service.ts` (`listAuditLogs`)
  - `apps/api/src/modules/dashboard/dto/dashboard.dto.ts`
  - `apps/api/src/modules/dashboard/dashboard.service.ts` (`getOwnerActivity`, `getManagerActivity`)
- **Strategy:**
  - Add shared `resolveFilterDateRange()` utility in `date-range.util.ts`:
    - Validates IANA `timezone` (default `'UTC'`).
    - Strictly validates calendar dates (rejecting impossible dates like `2026-02-30` and malformed strings).
    - Converts date-only `from` (`YYYY-MM-DD`) to inclusive local midnight UTC (`gte: startUtc`).
    - Converts date-only `to` (`YYYY-MM-DD`) to exclusive next-day local midnight UTC (`lt: endUtc`), forming half-open `[startUtc, endUtc)`.
    - Preserves timestamp-level precision (`gte` / `lte`) for full ISO-8601 timestamp inputs.
    - Rejects `from > to`, invalid dates, invalid timezones, and ranges exceeding `MAX_ANALYTICS_RANGE_DAYS` (366 days).
  - Add optional `timezone` query param to `ListPlatformAuditLogsQueryDto`, `OwnerActivityQueryDto`, and `ManagerActivityQueryDto`.
  - Apply `resolveFilterDateRange()` consistently in `listAuditLogs`, `getOwnerActivity`, and `getManagerActivity`.
- **Regression tests (Unit + PostgreSQL E2E):**
  - Date-only `from` and `to`, records at start of final day, late on final day, and excluded at next-day boundary.
  - Invalid date strings, `from > to`, invalid timezone, excessive range.
  - `Africa/Cairo` and `UTC` timezones across all three endpoints.

### A5-004 (MEDIUM) — Bound Tenant Details Queries
- **Affected files:**
  - `apps/api/src/modules/platform-admin/dto/platform-admin.dto.ts`
  - `apps/api/src/modules/platform-admin/platform-admin.controller.ts`
  - `apps/api/src/modules/platform-admin/platform-admin.service.ts` (`getTenantDetails`)
- **Strategy:**
  - Add `GetTenantDetailsQueryDto` with validated pagination parameters: `cafesPage` (default 1), `cafesLimit` (default 20, max 50), `branchesPage` (default 1), `branchesLimit` (default 20, max 50).
  - Query tenant header + exact `_count` separately from paginated `cafes` and `branches` queries in `Promise.all` with explicit `select` (no N+1, no unbounded relations).
  - Return `cafes`, `cafesMeta`, `branches`, `branchesMeta`, and exact database counts in `statistics.totalCafes` and `statistics.totalBranches`.
- **Regression tests (Unit + PostgreSQL E2E):**
  - Default pagination, max page size, invalid pagination (`400`).
  - Large tenant dataset (>20 cafes/branches) verifying bounded page size and exact total counts.
  - Correct tenant association and zero cross-tenant leakage.

### A5-005 (LOW) — Failed Administrative Operation Audit Logging
- **Affected files:**
  - `apps/api/src/modules/audit/audit.service.ts`
  - `apps/api/src/modules/platform-admin/platform-admin.service.ts`
- **Strategy:**
  - Add `WeakSet` cycle guard to `sanitizeAuditMetadata()` while preserving recursive secret redaction and depth limit.
  - In `PlatformAdminService`, emit `status: 'FAILURE'` audit logs via `auditService.log()` (outside any rolled-back transaction) when attempted admin mutations (`createTenant`, `updateTenant`, `updateTenantStatus`, `updateCafe`, `updateCafeStatus`, `updateBranchStatus`) fail due to business/state errors (not-found, duplicate slug, unknown plan/owner, or DB transaction error).
  - Preserve original business exceptions, avoid logging pre-attempt DTO validation errors, never create false `SUCCESS` records, and redact all sensitive keys.
- **Regression tests (Unit + PostgreSQL E2E):**
  - Success writes `SUCCESS`, failed mutation writes `FAILURE` with actor/role/action/entity/tenant/safe metadata.
  - Failed mutation leaves business state untouched and preserves original HTTP exception (`409`, `404`, `400`).
  - Recursive secret redaction and circular reference safety.

### A5-006 (LOW) — Test Coverage & Code Hygiene
- **Affected files:**
  - `apps/api/src/modules/dashboard/dashboard.service.ts` (remove unused `branchJoinSql`)
  - `apps/api/test/phase5-platform-dashboard.e2e-spec.ts` (ensure robust `try/finally` cleanup)
  - `apps/api/test/phase5-1-remediation.e2e-spec.ts` (new comprehensive PostgreSQL 16 E2E suite)
- **Strategy:**
  - Remove dead `branchJoinSql` and `void branchJoinSql;` from `computeScopedAnalytics`.
  - Add E2E coverage for `POST /platform-admin/tenants`, `PATCH /platform-admin/tenants/:tenantId`, `PATCH /platform-admin/cafes/:cafeId`, `GET /platform-admin/tenants/:tenantId/activity`, invalid UUIDs, unauthorized access, and cross-tenant/cross-branch boundaries.
  - Guarantee isolated test fixtures and deterministic `afterAll` cleanup even on test failures.

---

## 3. Verification Plan

1. `cd apps/api && npx prisma validate`
2. `cd apps/api && npx prisma migrate status`
3. `cd apps/api && npm test` (unit tests including new money, date-range, audit, platform-admin, dashboard specs)
4. `cd apps/api && npx jest --config ./test/jest-e2e.json test/phase5-1-remediation.e2e-spec.ts`
5. `cd apps/api && npm run test:e2e` (full regression including Phase 1–4.8 accounting/security suites and Phase 5)
6. `cd apps/api && npm run build`
7. `git diff --stat` and full changed-file review.
