# Phase 6.2.3 Implementation Report — Owner Analytics Dashboard

**Phase:** 6.2.3 — Owner Analytics Dashboard (`/dashboard/analytics`)  
**Date:** 2026-12-05  
**Scope:** Strictly Phase 6.2.3 (no Phase 6.2.4+ features, no backend modifications)  
**Status:** COMPLETE

---

## 1. Exact Files Changed

### Modified Files
- `apps/web/src/components/ui/date-range-filter.tsx` — Fixed `validateDateRange` off-by-one inclusive span calculation (`diffCalendarDays + 1 <= 366`, matching backend `resolveAnalyticsDateRange`), added strict calendar date verification (rejecting rollover dates such as `2026-02-30`), and exported `isValidTimezone` for IANA timezone validation.
- `apps/web/src/test/setup.ts` — Added a `ResizeObserver` polyfill for Vitest/jsdom so Recharts `ResponsiveContainer` renders deterministically in unit tests.

### Added Files
- `apps/web/src/app/dashboard/analytics/page.tsx` — `/dashboard/analytics` route entry protected by `<RoleGuard allowedTenantRoles={['OWNER']} requiredPermissions={[Permission.OWNER_ANALYTICS_READ]} allowSuperAdmin enforcePathRules>`.
- `apps/web/src/components/analytics/analytics-chart-card.tsx` — Shared accessible chart card wrapper with fixed `280px` chart container height, theme-token tooltip/axis styles, empty-state rendering, UTC-safe bucket label formatting (`formatAnalyticsBucket`), and mobile label truncation (`truncateChartLabel`).
- `apps/web/src/components/analytics/owner-analytics-summary.tsx` — 6 verified non-monetary summary KPI cards from `AnalyticsSummaryDto` plus an explicit currency-safety notice.
- `apps/web/src/components/analytics/owner-analytics-filters.tsx` — Period selector (`daily`, `weekly`, `monthly`, `custom`), custom `from`/`to` inputs, Cafe scope selector (All Cafes support), backend-verified Branch selector, IANA Timezone selector, active scope/resolved-range badges, Clear Filters action, and Refresh control.
- `apps/web/src/components/analytics/purchase-trends-chart.tsx` — Recharts `BarChart` for `purchaseTrends` (`completedPurchases`, `refundedPurchases`).
- `apps/web/src/components/analytics/customer-growth-chart.tsx` — Recharts `AreaChart` for `customerGrowth` (`newCustomers`).
- `apps/web/src/components/analytics/points-trends-chart.tsx` — Recharts `LineChart` for `pointsTrends` (`pointsEarned`, `pointsRedeemed`, `pointsExpired`, `pointsRefunded`).
- `apps/web/src/components/analytics/redemption-trends-chart.tsx` — Recharts dual-axis `ComposedChart` for `rewardRedemptionTrends` (`redemptionsCount` bars + `pointsSpent` line).
- `apps/web/src/components/analytics/branch-performance-chart.tsx` — Recharts `BarChart` + accessible breakdown table for `branchPerformance` (`completedPurchases`, `confirmedVisits`, `rewardRedemptions`, `refunds`, `pointsEarned`, `pointsRedeemed`, `status`).
- `apps/web/src/components/analytics/loyalty-program-performance-chart.tsx` — Recharts dual-axis `BarChart` + accessible breakdown table for `loyaltyProgramPerformance` (`qualifyingPurchases`, `pointsEarned`, `type`, `status`).
- `apps/web/src/components/analytics/owner-analytics-dashboard.tsx` — Main container orchestrating `useAuth`, `useApiQuery`, `buildOwnerAnalyticsPath`, date/timezone/UUID validation, Cafe→Branch reset, backend-verified branch list derivation from `branchPerformance`, SUPER_ADMIN tenant-context guard, loading skeletons, empty states, and API error/retry handling.
- `apps/web/src/components/analytics/owner-analytics-dashboard.test.tsx` — 13 comprehensive tests covering all 15 required test categories.
- `docs/PHASE_6_2_3_IMPLEMENTATION_REPORT.md` — This report.

No backend files were modified.

---

## 2. Backend Contract Verification

Verified against:
- `apps/api/src/modules/dashboard/dashboard.controller.ts`
- `apps/api/src/modules/dashboard/dto/dashboard.dto.ts`
- `apps/api/src/modules/dashboard/dashboard.service.ts`
- `apps/api/src/common/utilities/date-range.util.ts`
- `apps/api/src/common/services/authorization-policy.service.ts`

| Contract Item | Backend Reality | Frontend (`dashboard.ts` / `dashboard-api.ts`) | Match |
| --- | --- | --- | --- |
| Endpoint | `GET /dashboard/analytics` | `buildOwnerAnalyticsPath` → `/dashboard/analytics` (sole endpoint used) | Exact |
| Guards & Role | `TenantIsolationGuard`, `RolesGuard`, `PermissionsGuard`; `@TenantRoles(TenantRole.OWNER)` + `OWNER_ANALYTICS_READ` | `RoleGuard` (`OWNER`, `OWNER_ANALYTICS_READ`, `allowSuperAdmin`, `enforcePathRules`) | Exact |
| Query DTO | `OwnerAnalyticsQueryDto`: `period` (`daily` \| `weekly` \| `monthly` \| `custom`), `from`, `to`, `timezone` (max 64, valid IANA), `cafeId` (UUID), `branchId` (UUID) | `OwnerAnalyticsQuery` serialized via `buildOwnerAnalyticsPath` | Exact |
| Date Range Rules | `custom` requires both `from` & `to`; `from <= to`; inclusive span `diffCalendarDays(from, to) + 1 <= 366` | Validated by `validateDateRange` before enabling `useApiQuery` | Exact |
| Scope Resolution | `resolveOwnerScope` validates `cafeId` in tenant, validates `branchId` in tenant (and in `cafeId` if provided) | `selectedCafeId` & `selectedBranchId` validated as UUIDs; branch options derived from backend-verified `branchPerformance` | Exact |
| Response Contract | `scope`, `range`, `summary`, `purchaseTrends`, `customerGrowth`, `pointsTrends`, `rewardRedemptionTrends`, `branchPerformance`, `loyaltyProgramPerformance` | `OwnerAnalyticsResponse` | Exact |

---

## 3. Chart-by-Chart Data Mapping

| Chart Component | Response Dataset | Plotted / Displayed Fields | Unit / Meaning | Omitted Fields & Reason |
| --- | --- | --- | --- | --- |
| Summary KPIs (`OwnerAnalyticsSummary`) | `summary` | `completedPurchases`, `refundedPurchases`, `newCustomers`, `pointsEarned`, `pointsRedeemed`, `rewardRedemptions` | Exact integer counts & point totals; missing fields render `—` (never fabricated `0`) | `totalRevenue`, `totalRefundedAmount` — ungrouped multi-currency sums |
| Purchase Trends (`PurchaseTrendsChart`) | `purchaseTrends[]` | `bucket`, `completedPurchases`, `refundedPurchases` | Integer purchase counts per bucket | `revenue`, `refundedAmount` — ungrouped monetary sums |
| Customer Growth (`CustomerGrowthChart`) | `customerGrowth[]` | `bucket`, `newCustomers` | Integer count of new memberships joined per bucket | None |
| Points Trends (`PointsTrendsChart`) | `pointsTrends[]` | `bucket`, `pointsEarned`, `pointsRedeemed`, `pointsExpired`, `pointsRefunded` | Integer point counts per bucket | None |
| Reward Redemption Trends (`RedemptionTrendsChart`) | `rewardRedemptionTrends[]` | `bucket`, `redemptionsCount` (left axis), `pointsSpent` (right axis) | Integer redemption count vs. integer points spent | None |
| Branch Performance (`BranchPerformanceChart`) | `branchPerformance[]` | Chart: `completedPurchases`, `confirmedVisits`, `rewardRedemptions`; Table: `+ refunds`, `pointsEarned`, `pointsRedeemed`, `status`, `cafeName` | Integer activity counts & point totals per verified branch | `revenue` — ungrouped monetary sum |
| Loyalty Program Performance (`LoyaltyProgramPerformanceChart`) | `loyaltyProgramPerformance[]` | Chart: `qualifyingPurchases` (left axis), `pointsEarned` (right axis); Table: `+ type`, `status`, `cafeName` | Integer qualifying purchase count vs. integer points earned | `revenue` — ungrouped monetary sum |

All time-series charts plot only the exact buckets returned by the backend without zero-filling missing dates or fabricating zeros for absent fields.

---

## 4. Filter & Timezone Behavior

- **Periods:** `daily` (default), `weekly`, `monthly`, `custom`.
  - For preset periods (`daily`, `weekly`, `monthly`), `from` and `to` are intentionally omitted so the backend applies its exact preset windows (30 days / 12 weeks / 12 months).
  - For `custom`, both `from` and `to` (`YYYY-MM-DD`) are required, validated (`from <= to`, valid calendar date, inclusive span `<= 366` days), and serialized only when valid.
- **Timezone:** Defaults to the detected browser IANA timezone (`getBrowserTimezone()`, falling back to `UTC`), validated via `isValidTimezone`, selectable from common IANA zones, and always serialized as `timezone=...`. Invalid timezones block requests and render an error banner.
- **Cafe & Branch Scope:**
  - Defaults to **All Cafes** (`selectedCafeId = null`) and **All Branches** (`selectedBranchId = null`), intentionally omitting `cafeId` and `branchId` from the query string.
  - Explicitly supplied invalid UUIDs are rejected by `buildQueryString` with a validation error banner and zero API calls (never silently falling back to All Cafes).
  - Changing Cafe immediately resets `selectedBranchId` to `null`, calls `setActiveBranchId(null)`, clears cached branch options, and clears stale chart data via `useApiQuery`.
  - Branch selector options are populated strictly from backend-verified `branchPerformance` rows returned for the active `(tenantId, cafeId)` scope (`scope.branchId === null`), requiring zero additional endpoints beyond `GET /dashboard/analytics`.
- **Actions:** Clear Filters resets period, custom dates, timezone, cafe, and branch to defaults; Refresh invokes `refetch()`.

---

## 5. Currency Safety Decisions

- **Backend Inspection (`apps/api/src/modules/dashboard/dashboard.service.ts`):**
  - `computeScopedAnalytics` sums `purchases.amount` (`revenue`, `refunded_amount`, `totalRevenue`, `totalRefundedAmount`) without `GROUP BY currency` and returns no `currency` field.
  - `computeBranchPerformance` and `computeLoyaltyProgramPerformance` similarly compute ungrouped `prisma.purchase.groupBy({ _sum: { amount: true } })` with no currency metadata.
- **Decision:**
  - **Omitted:** All ungrouped monetary totals and series (`summary.totalRevenue`, `summary.totalRefundedAmount`, `purchaseTrends[].revenue`, `purchaseTrends[].refundedAmount`, `branchPerformance[].revenue`, `loyaltyProgramPerformance[].revenue`) are omitted from the UI so different currencies are never merged into a single displayed monetary figure and no currency/exchange rate is fabricated.
  - **Explained:** An accessible currency-safety notice (`data-testid="analytics-currency-safety-notice"`) explains this omission clearly in both Arabic and English.

---

## 6. Authorization Verification

- **Layout Guard (`apps/web/src/app/dashboard/layout.tsx`):** Preserved untouched.
- **Page Guard (`apps/web/src/app/dashboard/analytics/page.tsx`):** Defense-in-depth `RoleGuard` requiring `allowedTenantRoles={['OWNER']}`, `requiredPermissions={[Permission.OWNER_ANALYTICS_READ]}`, `allowSuperAdmin`, `enforcePathRules`.
- **Verified Behaviors (automated tests):**
  - `OWNER`: Authorized, renders `/dashboard/analytics`, sends `GET /dashboard/analytics` with `X-Tenant-Id`.
  - `MANAGER`: Blocked by `RoleGuard`, redirected to `/manager`, zero `/dashboard/analytics` requests fired.
  - `CASHIER`: Blocked by `RoleGuard`, redirected to `/dashboard/purchases`, zero `/dashboard/analytics` requests fired.
  - `SUPER_ADMIN` without active tenant context: Renders tenant-selection empty state with link to `/admin/tenants`, zero `/dashboard/analytics` requests fired.

---

## 7. Quality Gate & Test Results

1. **`npm run web:test` (`vitest run`):**
   - **Result:** PASS — **8 test files passed (8), 71 tests passed (71)**, 0 skipped, 0 failed.
   - New suite `src/components/analytics/owner-analytics-dashboard.test.tsx`: **13 tests passed** covering all 15 required scenarios (authorization, denial, period serialization, All Cafes, UUID rejection, date validation, timezone serialization, cafe→branch reset, stale-response protection, empty datasets, missing optional fields, error/retry, currency safety, responsive rendering, RTL/LTR & Light/Dark).
2. **`npm run web:typecheck` (`tsc --noEmit`):**
   - **Result:** PASS — exit code 0, 0 TypeScript errors.
3. **`npm run web:build` (`next build`):**
   - **Result:** PASS — compiled in 14.8s, linting & type checks passed, 15/15 static pages generated (`/dashboard/analytics`: `126 kB`, First Load JS `242 kB`).

---

## 8. Git State

- Base commit: `7fbdf86` (`main`, Phase 6.2.2 Owner Overview Dashboard).
- Backend files modified: **0**.
- Uncommitted Phase 6.2.3 changes (not committed per instructions):
  - Modified: `apps/web/src/components/ui/date-range-filter.tsx`, `apps/web/src/test/setup.ts`
  - Untracked: `apps/web/src/app/dashboard/analytics/`, `apps/web/src/components/analytics/`, `docs/PHASE_6_2_3_IMPLEMENTATION_REPORT.md`

---

## 9. Remaining Findings & Risks

- **Fixed during Phase 6.2.3 (Medium):** `validateDateRange` in `apps/web/src/components/ui/date-range-filter.tsx` previously allowed 367-day inclusive ranges (`diffDays > 366` instead of `diffDays + 1 > 366`) and accepted rollover calendar dates like `2026-02-30`. Hardened to match backend `resolveAnalyticsDateRange` exactly.
- **Backend multi-currency analytics grouping (Medium, out of Phase 6.2.3 scope):** Displaying monetary revenue/refund trends safely requires a future backend contract addition grouping monetary totals by ISO currency code.
- **Vitest CJS config advisory (Low, pre-existing):** Vitest logs a non-fatal notice about ESM syntax in `vitest.config.ts` without `"type": "module"`.
