# Phase 6.2.2 Implementation Report — Owner Dashboard Overview

**Phase:** 6.2.2 — Owner Dashboard Overview (`/dashboard`)  
**Date:** 2026-12-05  
**Scope:** Strictly Phase 6.2.2 (no Phase 6.2.3+ features, no backend modifications)  
**Status:** COMPLETE

---

## 1. Exact Files Changed

### Modified Files
- `apps/web/src/lib/query-params.ts` — Hardened `buildQueryString` so explicitly supplied invalid UUID query parameters (e.g., `cafeId: ''`, `'all'`, `'not-a-uuid'`) throw a validation error instead of being silently omitted into an All-Cafes request; `undefined` and `null` remain intentionally omitted for All Cafes.
- `apps/web/src/hooks/use-api-query.ts` — Cleared stale `data` immediately when `path`, `tenantId`, or `enabled` changes so switching Cafe or Tenant scope never renders stale data from a previous scope.
- `apps/web/src/app/dashboard/page.tsx` — Replaced legacy multi-endpoint overview with the Phase 6.2.2 Owner Dashboard Overview wrapped in `<RoleGuard allowedTenantRoles={['OWNER']} requiredPermissions={[Permission.OWNER_DASHBOARD_READ]} allowSuperAdmin enforcePathRules>`.
- `apps/web/src/services/dashboard-api.test.ts` — Updated and expanded query serialization tests to assert strict rejection of invalid UUID query params while omitting `undefined`/`null`.

### Added Files
- `apps/web/src/lib/format-utils.ts` — Pure formatting and allowlist utilities:
  - `formatMonetaryAmount`: decimal-string monetary formatter preserving exact digits and explicit ISO currency code without floating-point arithmetic or currency conversion.
  - `formatIntegerCount`: locale-aware integer count formatting.
  - `formatTimestamp`: safe ISO timestamp formatting with `null` fallback.
  - `extractAllowedActivityMetadata`: explicit allowlist filter for scalar activity metadata fields (never renders raw JSON or arbitrary keys).
  - `formatActivityActionLabel`: bilingual Arabic/English human-readable audit action labels.
- `apps/web/src/components/dashboard/owner-overview-scope-bar.tsx` — Accessible Cafe scope filter bar supporting All Cafes (`null`) and individual Cafe UUID selection, current scope indicator badge, all-time indicator, reset button, and manual refresh control.
- `apps/web/src/components/dashboard/owner-overview-kpis.tsx` — Responsive grid of verified, currency-safe `StatCard` metrics returned by `GET /dashboard/overview`.
- `apps/web/src/components/dashboard/owner-recent-activity.tsx` — Presentational Recent Activity list displaying actor (with safe `System` fallback), action, optional target (`entityType`/`entityId`), status badge, timestamp, and allowlisted scalar metadata only.
- `apps/web/src/components/dashboard/owner-recent-purchases.tsx` — Presentational Recent Purchases list displaying customer, branch, exact per-purchase monetary amount + actual currency, points earned, status badge, and timestamp.
- `apps/web/src/components/dashboard/owner-overview-dashboard.tsx` — Modular container orchestrating `useAuth`, `useApiQuery`, `buildOwnerOverviewPath`, scope validation, dependent branch reset (`setActiveBranchId(null)`), SUPER_ADMIN tenant-context guard, loading skeleton, empty states, and API error/retry handling.
- `apps/web/src/components/dashboard/owner-overview-dashboard.test.tsx` — 12 regression tests covering authorization, scope serialization, invalid UUID rejection, stale-response protection, API error/retry, empty states, metadata allowlisting, currency safety, SUPER_ADMIN tenant context, and RTL/dark theme compatibility.
- `docs/PHASE_6_2_2_IMPLEMENTATION_REPORT.md` — This report.

---

## 2. Dashboard Features Implemented

- **Route:** `/dashboard` backed exclusively by `GET /dashboard/overview` via `buildOwnerOverviewPath` (`apps/web/src/services/dashboard-api.ts`) and `useApiQuery` (no direct `fetch`, no mock data).
- **Scope & Filters:**
  - Defaults to **All Cafes** (`selectedCafeId = null`), omitting `cafeId` from the request URL.
  - Supports selecting any individual Cafe belonging to the active tenant (sends valid UUID `?cafeId=<uuid>`).
  - Explicitly displays the active scope indicator and an "All-time overview" badge (date-independent, matching backend `OwnerOverviewQueryDto`).
  - Resets dependent branch filter (`setActiveBranchId(null)`) on Cafe scope change and resets Cafe scope on Tenant switch.
  - Rejects explicitly supplied invalid UUIDs with a validation error banner and disables the query so an All-Cafes fallback request is never sent.
- **KPI Cards (8 verified, currency-safe metrics):**
  1. Total Cafes (`metrics.totalCafes`)
  2. Total Branches (`metrics.totalBranches`)
  3. Total Customers (`metrics.totalCustomers`)
  4. Active Loyalty Programs (`metrics.activeLoyaltyPrograms`)
  5. Total Points Issued (`metrics.totalPointsIssued`)
  6. Total Points Redeemed (`metrics.totalPointsRedeemed`)
  7. Active Rewards (`metrics.totalActiveRewards`)
  8. Total Purchases (`metrics.totalPurchases`, with non-monetary refunded count subtext from `metrics.totalRefunds`)
- **Recent Purchases:** Renders `recentPurchases` with customer name, branch name, exact decimal `amount` + actual `currency`, `pointsEarned`, `status`, and formatted `createdAt`.
- **Recent Activity:** Renders `recentActivity` with actor (`actor.fullName` or `System`/`النظام`), humanized `action`, optional `entityType`/`entityId`, `status`, `createdAt`, and allowlist-filtered scalar metadata if ever provided.
- **UX States:** Initial and scope-switch loading skeleton, tenant empty state, empty activity/purchase list states, API error banner with retry, responsive layout, Arabic RTL / English LTR, and Light / Dark themes using existing CSS variables and shared UI primitives.

---

## 3. Backend Endpoint & DTO Contract Verification

Verified against:
- `apps/api/src/modules/dashboard/dashboard.controller.ts`
- `apps/api/src/modules/dashboard/dto/dashboard.dto.ts`
- `apps/api/src/modules/dashboard/dashboard.service.ts`

| Contract Item | Backend Reality | Frontend (`dashboard.ts` / `dashboard-api.ts`) | Match |
| --- | --- | --- | --- |
| Endpoint | `GET /dashboard/overview` | `buildOwnerOverviewPath` → `/dashboard/overview` | Exact |
| Guards & Role | `TenantIsolationGuard`, `RolesGuard`, `PermissionsGuard`; `@TenantRoles(TenantRole.OWNER)` + `OWNER_DASHBOARD_READ` | `RoleGuard` (`OWNER`, `OWNER_DASHBOARD_READ`, `allowSuperAdmin`, `enforcePathRules`) | Exact |
| Query DTO | `OwnerOverviewQueryDto`: `{ cafeId?: string }` (`@IsOptional() @IsUUID()`), no date filters | `OwnerOverviewQuery`: `{ cafeId?: string \| null }`; omits nullish, rejects invalid UUID | Exact |
| `scope` | `{ tenantId, cafeId: string \| null }` | `OwnerOverviewScope` | Exact |
| `metrics` | `totalCafes`, `totalBranches`, `totalCustomers`, `activeLoyaltyPrograms`, `totalPointsIssued`, `totalPointsRedeemed`, `totalActiveRewards`, `totalPurchases`, `totalRevenue`, `totalRefunds`, `totalRefundedAmount` | `OwnerOverviewMetrics` | Exact |
| `recentActivity` | Last 10 tenant `auditLog` rows (`id`, `action`, `entityType`, `entityId`, `actorRole`, `status`, `createdAt`, `actor: { id, fullName } \| null`) | `OwnerOverviewRecentActivityItem[]` | Exact |
| `recentPurchases` | Last 10 scoped `purchase` rows (`id`, `cafeId`, `branchId`, `amount`, `currency`, `pointsEarned`, `status`, `createdAt`, `branch: { id, name }`, `customer: { id, fullName }`) | `OwnerOverviewRecentPurchaseItem[]` | Exact |

No backend files were modified.

---

## 4. Currency Behavior & Decision

- **Backend Inspection (`apps/api/src/modules/dashboard/dashboard.service.ts` L140–157 & `apps/api/src/modules/purchases/purchases.service.ts` L95):**
  - `DashboardService.getOwnerOverview` computes `totalRevenue` and `totalRefundedAmount` using ungrouped `prisma.purchase.aggregate({ _sum: { amount: true } })`.
  - The response exposes **no aggregate `currency` field** and **no per-currency breakdown**.
  - Individual `Purchase` rows persist their own `currency` string (`(dto.currency ?? 'EGP').trim().toUpperCase()`), and different cafes within a tenant can also have different `LoyaltyRule.currency` defaults.
  - Because `recentPurchases` only returns the last 10 records, currency uniformity across all-time historical purchases **cannot be established** for either All-Cafes or single-Cafe scopes.
- **Decision:**
  - **Hidden:** `totalRevenue` and `totalRefundedAmount` aggregate monetary totals are intentionally hidden on `/dashboard` to guarantee a mixed-currency sum is never displayed as a single monetary amount and no currency or exchange rate is invented.
  - **Retained safely:** `totalRefunds` (pure integer count) is displayed as non-monetary subtext on the Total Purchases card, and each individual item in **Recent Purchases** displays its exact decimal `amount` paired with its actual `currency` via pure string formatting (`formatMonetaryAmount`, zero floating-point math).

---

## 5. Authorization Verification

- **Layout Guard (`apps/web/src/app/dashboard/layout.tsx`):** Preserved untouched (`allowedTenantRoles={['OWNER', 'MANAGER', 'CASHIER']}`, `allowSuperAdmin`, `enforcePathRules`).
- **Page Guard (`apps/web/src/app/dashboard/page.tsx`):** Defense-in-depth `RoleGuard` explicitly requiring `allowedTenantRoles={['OWNER']}`, `requiredPermissions={[Permission.OWNER_DASHBOARD_READ]}`, `allowSuperAdmin`, `enforcePathRules`.
- **Verified Behaviors (automated tests):**
  - `OWNER`: Authorized, mounts overview, sends `GET /dashboard/overview` with `X-Tenant-Id`.
  - `MANAGER`: Blocked by `RoleGuard`, redirected to `/manager`, zero `/dashboard/overview` requests fired.
  - `CASHIER`: Blocked by `RoleGuard`, redirected to `/dashboard/purchases`, zero `/dashboard/overview` requests fired.
  - `SUPER_ADMIN` without active tenant context: Preserved; renders tenant-selection prompt with link to `/admin/tenants` and fires zero `/dashboard/overview` requests.

---

## 6. Tests & Exact Quality Gate Results

Executed in `apps/web`:

1. **`npm run test` (`vitest run`):**
   - **Result:** PASS — **7 test files passed (7), 58 tests passed (58)**, 0 skipped, 0 failed, 0 console errors/warnings.
   - Breakdown:
     - `src/services/api.test.ts` (8 tests)
     - `src/services/dashboard-api.test.ts` (11 tests)
     - `src/lib/permissions.test.ts` (7 tests)
     - `src/providers/auth-provider.test.tsx` (8 tests)
     - `src/components/auth/role-guard.test.tsx` (7 tests)
     - `src/components/ui/shared-primitives.test.tsx` (5 tests)
     - `src/components/dashboard/owner-overview-dashboard.test.tsx` (12 tests)
2. **`npm run typecheck` (`tsc --noEmit`):**
   - **Result:** PASS — exit code 0, 0 TypeScript errors.
3. **`npm run build` (`next build`):**
   - **Result:** PASS — compiled in 10.2s, linting and type validation passed, 14/14 static pages generated (`/dashboard` route size: 10.7 kB, First Load JS: 122 kB).

---

## 7. Initial Baseline Failure Investigation

- **Finding:** Root `package.json` does not define `test` or `typecheck` scripts — it defines workspace-prefixed scripts (`web:test`, `web:typecheck`, `web:build`, `api:test`). Invoking `npm run typecheck` or `npm run test` from the monorepo root exits immediately with code 1 (`Missing script`), whereas running them inside `apps/web` (or via `npm run web:typecheck` / `npm run web:test`) succeeds cleanly.
- **Classification:** Environment/invocation-directory mismatch (not a code or test failure).

---

## 8. Git State

- Base commit: `5d73080` (`main`, Phase 6.2.1 foundation).
- Backend files modified: **0**.
- Uncommitted Phase 6.2.2 changes (not committed per instructions):
  - Modified: `apps/web/src/app/dashboard/page.tsx`, `apps/web/src/hooks/use-api-query.ts`, `apps/web/src/lib/query-params.ts`, `apps/web/src/services/dashboard-api.test.ts`
  - Untracked: `apps/web/src/lib/format-utils.ts`, `apps/web/src/components/dashboard/*`, `docs/PHASE_6_2_2_IMPLEMENTATION_REPORT.md`

---

## 9. Findings & Remaining Risks

### Findings Discovered & Resolved During Phase 6.2.2
- **High (Resolved):** `buildQueryString` in `apps/web/src/lib/query-params.ts` previously dropped invalid UUID strings (such as `cafeId: 'not-a-uuid'` or `'all'`) silently, converting an invalid Cafe selection into an All-Cafes request. Fixed to throw a validation error for any explicitly supplied non-nullish invalid UUID while preserving `undefined`/`null` as All Cafes.
- **Medium (Resolved):** `useApiQuery` retained previous `data` during scope/tenant transitions until the new request resolved. Fixed to clear `data` immediately on scope/tenant change or when disabled.
- **Medium (Mitigated in UI — Backend Limitation):** `GET /dashboard/overview` sums `purchase.amount` across all purchases without currency grouping or returning an aggregate currency field. Mitigated safely by hiding `totalRevenue` and `totalRefundedAmount` on the overview page until backend currency-grouped aggregates exist.
- **Low (Noted):** `GET /dashboard/overview` returns `recentActivity` scoped at the tenant level (`where: { tenantId }`), even when a specific `cafeId` is selected. The UI explicitly labels the Recent Activity card with a `Tenant-wide` / `نطاق المؤسسة` badge so Owners are not misled.

### Remaining Risks
- **Backend aggregate currency support (Medium, out of Phase 6.2.2 scope):** Displaying tenant/cafe aggregate revenue and refunded totals safely requires a future backend contract addition (e.g., per-currency breakdown array or explicit currency grouping).
- **Vitest CJS config warning (Low, pre-existing):** Vitest logs a non-fatal advisory about ESM syntax in `vitest.config.ts` without `"type": "module"`.
