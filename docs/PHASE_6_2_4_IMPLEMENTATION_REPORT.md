# Phase 6.2.4 Implementation Report — Cafe Management

**Phase:** 6.2.4 — Cafe Management (`/dashboard/cafes`)  
**Date:** 2026-12-05  
**Scope:** Strictly Phase 6.2.4 (no Phase 6.2.5+ features, no backend modifications)  
**Status:** COMPLETE

---

## 1. Exact Files Changed

### Modified Files
- `apps/web/src/types/api.ts` — Added optional `updatedAt?: string;` to `CafeItem` to reflect Prisma `Cafe.updatedAt` so timestamps are rendered only when returned.
- `apps/web/src/providers/auth-provider.tsx` — Added public `refreshCafes(): Promise<CafeItem[]>` to `AuthContextValue` with sequence-guarded async refresh, active cafe preservation (without auto-switching to newly created cafes), automatic fallback & dependent branch reset when the selected cafe becomes inactive or invalid, and `localStorage` cleanup of stale `cl_active_cafe_id` / `cl_active_branch_id` keys.
- `apps/web/src/providers/auth-provider.test.tsx` — Added 3 tests verifying `refreshCafes()` active-cafe preservation, dependent branch reset when a cafe becomes inactive/invalid, and tenant-switch cache isolation.

### Added Files
- `apps/web/src/lib/cafe-validation.ts` — Decimal-safe validation (`parseDecimalAmountAtLeastOne` using regex + `BigInt` integer check without floating-point arithmetic), HTTP/HTTPS URL validation, ISO 3-letter currency normalization, Create/Update DTO payload builders (omitting blank optional fields and blocking unauthorized `status` submission), and decimal-safe `formatLoyaltyRuleSummary`.
- `apps/web/src/components/cafes/create-cafe-modal.tsx` — Owner-only Create Cafe modal matching `CreateCafeDto` (`name`, `description`, `logoUrl`, `amountPerPoint`, `minRedeemPoints`, `currency`), with blank initial loyalty rule fields (no fabricated defaults), inline accessible validation errors, backend error banner, and duplicate-submission guard (`submittingRef` + `submitting` state).
- `apps/web/src/components/cafes/edit-cafe-modal.tsx` — Edit Cafe modal matching `UpdateCafeDto` (`name`, `description`, `logoUrl`, and `status` for `OWNER`/`SUPER_ADMIN` only), read-only base loyalty rule display, `ConfirmDialog` for status changes, backend error banner, and duplicate-submission guard.
- `apps/web/src/components/cafes/cafe-detail-drawer.tsx` — Slide-over `Drawer` calling `GET /cafes/:cafeId` (`getCafe`) with abort/sequence protection, displaying verified metadata, loyalty rule summary, timestamps (when returned), authorized branches list, loading/error/retry states, and role-gated Edit action.
- `apps/web/src/components/cafes/cafe-management-page.tsx` — Responsive `/dashboard/cafes` page using `useApiQuery` + `buildCafesListPath`, `DataTable`, `PaginationControls`, role-gated actions, branch-locked read-only notice, SUPER_ADMIN missing-tenant empty state, and `Promise.all([refetch(), refreshCafes()])` after mutations.
- `apps/web/src/app/dashboard/cafes/page.tsx` — Route entry wrapped in `<RoleGuard allowedTenantRoles={['OWNER', 'MANAGER']} allowSuperAdmin enforcePathRules>`.
- `apps/web/src/components/cafes/cafe-management-page.test.tsx` — 9 integration/component tests covering Owner listing/create/update, Tenant-wide Manager read & metadata-only update, Branch-locked Manager restrictions, Cashier denial, backend validation errors, duplicate-submission prevention, API error/retry, and absence of unsupported search/delete controls.
- `docs/PHASE_6_2_4_IMPLEMENTATION_REPORT.md` — This report.

No backend files were modified.

---

## 2. Backend Contract Verification

Verified against:
- `apps/api/src/modules/cafes/cafes.controller.ts`
- `apps/api/src/modules/cafes/cafes.service.ts`
- `apps/api/src/modules/cafes/dto/cafe.dto.ts`
- `apps/api/src/common/dto/pagination.dto.ts`
- `apps/api/src/common/services/staff-authorization.service.ts`
- `apps/api/prisma/schema.prisma` (`Cafe`, `CafeStatus`, `LoyaltyRule`)

| Endpoint | Backend Guards & Roles | Backend DTO / Query | Frontend Usage (`dashboard-api.ts`) |
| --- | --- | --- | --- |
| `GET /cafes` | `TenantIsolationGuard`, `RolesGuard`; `OWNER`, `MANAGER`, `CASHIER` (scoped via `resolveAuthorizedCafeId`) | `PaginationQueryDto` (`page`, `limit`; **no search parameter**) | `buildCafesListPath({ page, limit })` via `useApiQuery` |
| `GET /cafes/:cafeId` | `TenantIsolationGuard`, `RolesGuard`; `OWNER`, `MANAGER`, `CASHIER` (verified via `assertCafeAccess`) | `ParseUUIDPipe` on `cafeId` | `getCafe(cafeId, { tenantId, signal })` in `CafeDetailDrawer` |
| `POST /cafes` | `TenantIsolationGuard`, `RolesGuard`; `OWNER` (+ `SUPER_ADMIN`) | `CreateCafeDto`: `name` (required), `description?`, `logoUrl?` (`@IsUrl`), `amountPerPoint?` (`@IsNumber @Min(1)`), `minRedeemPoints?` (`@IsInt @Min(1)`), `currency?` (`@IsString`) | `createCafe(payload, { tenantId })` in `CreateCafeModal` |
| `PATCH /cafes/:cafeId` | `TenantIsolationGuard`, `RolesGuard`; `OWNER`, `MANAGER` + `assertTenantWideManagement` (denies branch-locked `MANAGER` with 403) | `UpdateCafeDto`: `name?`, `description?`, `logoUrl?` (`@IsUrl`), `status?` (`ACTIVE` \| `INACTIVE` \| `SUSPENDED`) | `updateCafe(cafeId, payload, { tenantId })` in `EditCafeModal` |

Unsupported operations intentionally **not** exposed:
- No search input (`GET /cafes` has no backend search query parameter).
- No delete action (no `DELETE /cafes/:cafeId` endpoint exists).
- No loyalty rule mutation on `PATCH /cafes/:cafeId` (`UpdateCafeDto` does not include loyalty rule fields).

---

## 3. Role and Authorization Matrix

No new permission enum values were invented. Route and UI checks align strictly with `apps/web/src/lib/permissions.ts` and backend guards:

| Role | Route `/dashboard/cafes` | List Cafes (`GET /cafes`) | View Details (`GET /cafes/:cafeId`) | Create Cafe (`POST /cafes`) | Edit Metadata (`name`, `description`, `logoUrl`) | Change Status (`ACTIVE` / `INACTIVE` / `SUSPENDED`) |
| --- | --- | --- | --- | --- | --- | --- |
| `OWNER` | Allowed | All tenant cafes | Allowed | Allowed | Allowed | Allowed (with `ConfirmDialog`) |
| `SUPER_ADMIN` (with active tenant) | Allowed | All tenant cafes | Allowed | Allowed | Allowed | Allowed (with `ConfirmDialog`) |
| `SUPER_ADMIN` (no active tenant) | Allowed (empty state) | Blocked (0 API calls) | — | — | — | — |
| Tenant-wide `MANAGER` (`branchId === null`) | Allowed | All tenant cafes | Allowed | Denied (UI hidden + backend 403) | Allowed | Denied in UI (`status` omitted from `PATCH` payload) |
| Branch-locked `MANAGER` (`branchId !== null`) | Allowed (read-only notice) | Assigned branch's cafe only | Assigned branch's cafe only (other IDs rejected by backend 403) | Denied (UI hidden + backend 403) | Denied (UI hidden + backend 403) | Denied (UI hidden + backend 403) |
| `CASHIER` | Denied (`RoleGuard` redirects to `/dashboard/purchases`) | 0 calls from `/dashboard/cafes` | Denied | Denied | Denied | Denied |

---

## 4. Cafe Creation & Update Behavior

- **Create Cafe (`CreateCafeModal`):**
  - Optional loyalty rule inputs (`amountPerPoint`, `minRedeemPoints`, `currency`) initialize empty (`''`) so the frontend never fabricates default loyalty rules; blank fields are omitted from the request body so the backend applies its own defaults.
  - `amountPerPoint` is validated with strict decimal syntax (`/^\d+(?:\.\d{1,2})?$/`) and `BigInt` integer-part comparison (`>= 1n`) without floating-point arithmetic.
  - `currency` is trimmed and normalized to uppercase 3-letter ISO code (`/^[A-Z]{3}$/`).
  - Duplicate submissions are blocked using both `submittingRef` (synchronous re-entry guard) and `submitting` button state.
  - Backend validation errors (400/403/409/500) render clearly inside the modal via `ErrorBanner`.
- **Edit Cafe (`EditCafeModal`):**
  - Populates current values (`name`, `description`, `logoUrl`, and `status` for `OWNER`/`SUPER_ADMIN`).
  - Never submits `logoUrl: ""` (avoiding `@IsUrl()` rejection) and never submits `status` for Tenant-wide `MANAGER`.
  - Status changes require explicit confirmation through `ConfirmDialog` explaining operational impact on branches and active context.

---

## 5. AuthProvider Refresh Behavior & Cache Isolation

- Added public `refreshCafes()` on `AuthProvider` (`apps/web/src/providers/auth-provider.tsx`) instead of mutating private state or forcing logout/login:
  - Uses `contextLoadSeqRef` so in-flight responses from earlier refreshes or prior tenants are discarded safely.
  - After Cafe creation or update, `CafeManagementPage` runs `await Promise.all([refetch(), refreshCafes()])`.
  - **Active Cafe preservation:** If `selectedCafeId` is still present and `ACTIVE`, it remains selected (new cafes appear in `AuthProvider.cafes` immediately without auto-switching away from the user's current cafe). If `selectedCafeId === null` ("All Cafes" for `OWNER`/`SUPER_ADMIN`), `null` is preserved.
  - **Invalid/Deactivated Cafe handling:** If the previously selected cafe is removed or transitions to `INACTIVE`/`SUSPENDED`, `refreshCafes()` immediately clears `selectedBranchId` and `localStorage.cl_active_branch_id` (unless branch-locked), falls back to the first `ACTIVE` cafe (or `null` if none), and reloads branches for the fallback cafe.
  - **Tenant switch isolation:** `setActiveTenantId` synchronously clears `cafes`, `selectedCafeId`, `branches`, `selectedBranchId`, and `localStorage` cafe/branch keys while advancing `contextLoadSeqRef`. `CafeManagementPage` also resets `page` to `1` and closes open modals/drawers on `activeTenantId` change, while `useApiQuery` clears stale data on `tenantId` scope changes.

---

## 6. Quality Gate & Test Results

1. **`npm run web:test` (`vitest run`):**
   - **Result:** PASS — **9 test files passed (9), 83 tests passed (83)**, 0 skipped, 0 failed.
   - `src/components/cafes/cafe-management-page.test.tsx`: **9 tests passed** (scenarios 1–10, 14, 15).
   - `src/providers/auth-provider.test.tsx`: **11 tests passed** (including 3 new tests for scenarios 10, 11, 12, 13).
2. **`npm run web:typecheck` (`tsc --noEmit`):**
   - **Result:** PASS — exit code 0, 0 TypeScript errors.
3. **`npm run web:build` (`next build`):**
   - **Result:** PASS — compiled in 13.7s, linting & type checks passed, 16/16 static pages generated (`/dashboard/cafes`: `10.9 kB`, First Load JS `128 kB`).

---

## 7. Git Status

- Base commit: `aeb09fb` (`main`, Phase 6.2.3 Owner Analytics Dashboard).
- Backend files modified: **0**.
- Uncommitted Phase 6.2.4 changes (not committed per instructions):
  - Modified: `apps/web/src/types/api.ts`, `apps/web/src/providers/auth-provider.tsx`, `apps/web/src/providers/auth-provider.test.tsx`
  - Untracked: `apps/web/src/lib/cafe-validation.ts`, `apps/web/src/app/dashboard/cafes/`, `apps/web/src/components/cafes/`, `docs/PHASE_6_2_4_IMPLEMENTATION_REPORT.md`

---

## 8. Remaining Findings

- **Backend `UpdateCafeDto` description/logoUrl clearing semantics (Low, backend out of scope):** `UpdateCafeDto.logoUrl` uses `@IsUrl()`, so an existing `logoUrl` cannot be cleared to `null` via `PATCH /cafes/:cafeId` without a backend DTO update allowing `null`. The UI omits empty `logoUrl` on update to avoid 400 validation errors.
- **Vitest CJS config advisory (Low, pre-existing):** Vitest logs a non-fatal notice about ESM syntax in `vitest.config.ts` without `"type": "module"`.
