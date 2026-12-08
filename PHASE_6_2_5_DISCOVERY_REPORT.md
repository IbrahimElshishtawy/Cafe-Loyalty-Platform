# Phase 6.2.5 Discovery Report — Branch Management & Performance

**Document Type:** Read-Only Architectural Discovery & Implementation Plan  
**Target Phase:** Phase 6.2.5 — Branch Management & Performance (`/dashboard/branches` & `/dashboard/branches/[branchId]`)  
**Date:** 2026-12-08  
**Policy:** Strictly read-only discovery — 0 source/test/config files modified, no implementation started.

> **Epistemic Convention:** Every claim in Sections 1–4 is a **Confirmed Fact** verified directly from repository source code. Sections 5, 7, and 8 are **Recommendations** grounded in those confirmed facts. Section 9 explicitly separates **Open Questions & Blockers** requiring product/security decisions before implementation begins.

---

## 1. Existing Architecture Audit (Confirmed Facts)

### 1.1 Prisma Data Model (`apps/api/prisma/schema.prisma`)
- **`Branch` (`lines 428–463`):**
  - Core fields: `id` (UUID), `tenantId` (UUID), `cafeId` (UUID), `publicCode` (`String? @unique`, generated as `br_<12 hex>`), `name` (`String`), `address` (`String?`), `status` (`BranchStatus`: `ACTIVE` | `INACTIVE`, default `ACTIVE`), `createdAt`, `updatedAt`, `deletedAt` (`DateTime?`).
  - Location & GPS check-in fields: `latitude` (`Decimal(10, 7)?`), `longitude` (`Decimal(10, 7)?`), `geofenceRadius` (`Int`, default `200`), `checkinRadiusMeters` (`Int`, default `50`), `checkinMaxAccuracyMeters` (`Int`, default `50`), `checkinMaxLocationAgeSeconds` (`Int`, default `15`), `checkinChallengeTtlSeconds` (`Int`, default `120`).
  - Relations: `tenant`, `cafe`, `staffMembers` (`TenantMember[]`), `memberships`, `qrTokens`, `customerVisits`, `visitChallenges`, `visitPasses`, `purchases`, `rewardRedemptions`, `geofenceEvents`.
  - Soft-delete only (`deletedAt`); no hard-delete endpoint exists.
- **`TenantMember` (`lines 369–387`):** `branchId` (`String? @db.Uuid`, nullable). `branchId === null` represents tenant-wide `OWNER` or tenant-wide `MANAGER`; `branchId !== null` represents branch-locked `MANAGER` or `CASHIER`.
- **`SubscriptionPlan` (`lines 311–327`):** Enforces `maxBranches` (default `1`) and `maxStaff` (default `5`) atomically on creation under `SELECT ... FOR UPDATE` on `tenants`.

### 1.2 Existing Backend Modules & Guards
- **Operational Branches:** `apps/api/src/modules/branches/` (`BranchesController`, `BranchesService`, `CreateBranchDto`, `UpdateBranchDto`). Guarded by `TenantIsolationGuard` + `RolesGuard` + `StaffAuthorizationService`.
- **Owner Branch Performance:** `apps/api/src/modules/dashboard/dashboard.controller.ts` & `dashboard.service.ts` (`getOwnerBranches`, `getOwnerBranchDetail`, `computeCashierActivity`). Guarded by `TenantIsolationGuard` + `RolesGuard` + `PermissionsGuard` + `@TenantRoles(TenantRole.OWNER)` + `@RequirePermissions(Permission.OWNER_BRANCHES_READ)` + `AuthorizationPolicyService.resolveOwnerScope`.
- **Tenant Staff Management:** `apps/api/src/modules/tenants/tenants.controller.ts` & `tenants.service.ts` (`listMembers`, `addMember`, `updateMember`).
- **Manager Dashboard (separate Phase 6.3 surface):** `apps/api/src/modules/dashboard/manager-dashboard.controller.ts` (`/manager/dashboard`, `/manager/analytics`, `/manager/activity`) — out of Phase 6.2.5 scope.

### 1.3 Existing Frontend Types, API Service, Auth Context & Navigation
- **Typed API Service (`apps/web/src/services/dashboard-api.ts`):** Already implements and unit-tests:
  - `buildOwnerBranchesPath`, `getOwnerBranches` → `GET /dashboard/branches`
  - `buildOwnerBranchDetailPath`, `getOwnerBranchDetail` → `GET /dashboard/branches/:branchId`
  - `buildCafeBranchesListPath`, `listCafeBranches` → `GET /cafes/:cafeId/branches`
  - `createBranch` → `POST /cafes/:cafeId/branches`
  - `updateBranch` → `PATCH /branches/:branchId`
  - Note: Tenant staff endpoints (`/tenants/:tenantId/members`) are NOT yet wrapped in `dashboard-api.ts` (currently called via raw `apiRequest` in legacy `branches/page.tsx`).
- **Types (`apps/web/src/types/api.ts`, `apps/web/src/types/dashboard.ts`):** `BranchItem`, `TenantMemberItem`, `OwnerBranchesQuery`, `OwnerBranchComparisonItem`, `OwnerBranchesResponse`, `OwnerBranchDetailQuery`, `OwnerBranchDetailResponse`, `CashierPerformanceItem`, `CreateBranchPayload`, `UpdateBranchPayload` already exist and match backend responses. (`BranchItem` is missing optional `updatedAt?: string`.)
- **AuthProvider (`apps/web/src/providers/auth-provider.tsx`):** Stores `activeTenantId`, `activeTenant`, `cafes`, `selectedCafeId`, `activeCafe`, `branches`, `activeBranchId`, `assignedBranchId`, `isBranchLocked`, `isTenantWideManager`, `isOwner`, `isPlatformAdmin`, `refreshCafes()`. Note: `AuthProvider` currently has **no dedicated `refreshBranches()`** method (calling `refreshCafes()` refreshes both cafes and the active cafe's branches).
- **Navigation & Route Authorization (`apps/web/src/config/navigation.ts`, `apps/web/src/lib/permissions.ts`):**
  - `OWNER_NAV_ITEMS`: `/dashboard/branches` (`requiredPermissions: [Permission.OWNER_BRANCHES_READ]`).
  - `MANAGER_NAV_ITEMS`: `/dashboard/branches` (`exact: true`).
  - `CASHIER_NAV_ITEMS`: excluded.
  - `isPathAuthorizedForUser` (`permissions.ts:272-320`):
    - `/dashboard/branches` (exact): allowed for `SUPER_ADMIN`, `OWNER`, `MANAGER` (both tenant-wide and branch-locked); denied for `CASHIER`.
    - `/dashboard/branches/:branchId`: allowed ONLY for `SUPER_ADMIN` and `OWNER`; explicitly **denied** for `MANAGER` and `CASHIER`.
- **Shared UI Primitives Available:** `DataTable`, `PaginationControls`, `PageHeader`, `StatCard`, `StatusBadge`, `Button`, `Modal`, `Drawer`, `ConfirmDialog`, `ErrorBanner`, `EmptyState`, `LoadingSkeleton`, `Input`, `Select`, `DateRangeFilter`, `Tabs`, `FilterBar`, `ToastProvider`/`useToast`, Recharts (`ResponsiveContainer`, `BarChart`).

### 1.4 Existing Legacy Page Technical Debt (`apps/web/src/app/dashboard/branches/page.tsx`)
Confirmed issues in the pre-Phase-6.2 legacy `branches/page.tsx` (665 lines):
1. No page-level `RoleGuard`; uses `activeTenant?.role === 'OWNER'` directly so **`SUPER_ADMIN` with an active tenant has `canManage = false`**.
2. Displays "Add Branch" button to **branch-locked `MANAGER`** (whose `POST /cafes/:cafeId/branches` fails with `403`).
3. Hardcoded `limit=50` with no pagination; no Cafe selector (depends solely on sidebar `activeCafe`); no Branch Performance comparison (`GET /dashboard/branches`) or Branch Detail page (`/dashboard/branches/[branchId]`).
4. Does not expose `latitude`, `longitude`, check-in tuning fields, or `publicCode`; silently coerces invalid `geofenceRadius` via `Number(geofenceRadius) || 200`; no `ConfirmDialog` for status changes; no duplicate-submission ref guard; does not refresh `AuthProvider` after branch creation/update.

---

## 2. Backend API Contract Inventory (Confirmed Facts)

All endpoints require `Authorization: Bearer <jwt>` (or `HttpOnly` auth cookie) and `X-Tenant-Id: <tenant-uuid>` (validated by `TenantIsolationGuard`), plus `X-CSRF-Token` on non-`GET` cookie-authenticated requests.

| # | Method & Exact Route | Tenant Roles / Permissions | Scope & Isolation | Query / Request DTO | Response & Pagination | Errors | Implemented & E2E Tested? |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `GET /api/v1/cafes/:cafeId/branches` | `OWNER`, `MANAGER`, `CASHIER` (+ `SUPER_ADMIN`); no `PermissionsGuard` | `assertCafeAccess`; branch-locked `MANAGER`/`CASHIER` restricted to `id = staffBranchId` | `PaginationQueryDto`: `page` (≥1, def 1), `limit` (1..100, def 20). **No search, status filter, or sort.** | `PaginatedResult<Branch>` ordered by `createdAt asc` | 400 invalid UUID/pagination, 403 unauthorized cafe, 404 cafe not found | Yes (`phase1`, `phase4-6`, `phase4-8`) |
| 2 | `POST /api/v1/cafes/:cafeId/branches` | `OWNER`, `MANAGER` (+ `SUPER_ADMIN`); `assertTenantWideManagement` denies branch-locked `MANAGER` | Cafe must belong to tenant and be `ACTIVE`; enforces `subscriptionPlan.maxBranches` atomically; issues initial static QR | `CreateBranchDto`: `name` (req), `address?`, `latitude?` (`@IsLatitude`), `longitude?` (`@IsLongitude`), `geofenceRadius?` (int 50–5000, def 200), `checkinRadiusMeters?` (int 10–500, def 50), `checkinMaxAccuracyMeters?` (int 5–500, def 50), `checkinMaxLocationAgeSeconds?` (int 5–300, def 15), `checkinChallengeTtlSeconds?` (int 30–600, def 120) | Created `Branch` (`201`) | 400 validation, 403 branch-locked manager / inactive cafe / plan limit, 404 cafe not found | Yes (`phase1`, `phase4-6`, `phase4-8`) |
| 3 | `PATCH /api/v1/branches/:branchId` | `OWNER`, `MANAGER` (+ `SUPER_ADMIN`) | `assertBranchAccess(..., { requireActive: false })` — allows `OWNER`, tenant-wide `MANAGER`, **and branch-locked `MANAGER` on their own branch** | `UpdateBranchDto`: all `CreateBranchDto` fields optional + `status?: BranchStatus` (`ACTIVE` \| `INACTIVE`) | Updated `Branch` (`200`) | 400 validation, 403 unauthorized branch, 404 branch not found | Yes (`phase1`; status restriction gap noted in §3) |
| 4 | `GET /api/v1/dashboard/branches` | `OWNER` (+ `SUPER_ADMIN`); `OWNER_BRANCHES_READ` | `resolveOwnerScope(tenantId, { cafeId })`; tenant-isolated, optional `cafeId` filter (omitted = All Cafes) | `OwnerBranchesQueryDto`: `page`, `limit`, `cafeId?` (UUID), `period?` (`daily`\|`weekly`\|`monthly`\|`custom`), `from?`, `to?`, `timezone?` (max 64 IANA). **No search/status/sort.** | `PaginatedResult<OwnerBranchComparisonItem>` (`branch` + `cafe` + `statistics` + `staffPerformance[]`), `createdAt asc` | 400 invalid UUID/date/timezone, 403 non-OWNER, 404 cafe not in tenant | Yes (implemented in Phase 5; E2E in `phase5-platform-dashboard` / `phase5-1`) |
| 5 | `GET /api/v1/dashboard/branches/:branchId` | `OWNER` (+ `SUPER_ADMIN`); `OWNER_BRANCHES_READ` | `resolveOwnerScope(tenantId, { branchId })`; single branch verified in tenant | `OwnerBranchDetailQueryDto`: `period?`, `from?`, `to?`, `timezone?`, `recentLimit` (int 1..50, def 10) | `OwnerBranchDetailResponse`: `branch`, `range`, `statistics`, `cashierPerformance[]`, `recentPurchases[]` | 400 invalid UUID/date/timezone/limit, 403 non-OWNER, 404 branch not in tenant | Yes (implemented in Phase 5) |
| 6 | `GET /api/v1/tenants/:tenantId/members` | `OWNER`, `MANAGER` (+ `SUPER_ADMIN`) | Branch-locked `MANAGER` filtered to `{ branchId: staffBranchId }`; `OWNER`/tenant-wide `MANAGER` see all tenant staff | `PaginationQueryDto` (`page`, `limit`). **No search/role/branch query filter.** | `PaginatedResult<TenantMemberItem>` (`user`, `branch`) | 403 cashier/outsider | Yes (`phase1`, `phase4-6`) |
| 7 | `POST /api/v1/tenants/:tenantId/members` | `OWNER`, `MANAGER` (+ `SUPER_ADMIN`) | Branch-locked `MANAGER` can ONLY add `CASHIER` to own `staffBranchId`; only `OWNER`/`SUPER_ADMIN` can assign `OWNER`; enforces `maxStaff` | `AddTenantMemberDto`: `identifier` (email/phone), `role` (`OWNER`\|`MANAGER`\|`CASHIER`), `branchId?` (UUID \| null; required for `CASHIER`) | Created `TenantMember` (`201`) | 400 missing branch for cashier, 403 role/branch escalation or plan limit, 404 user/branch not found, 409 already member | Yes (`phase4-6`) |
| 8 | `PATCH /api/v1/tenants/:tenantId/members/:memberId` | `OWNER` (+ `SUPER_ADMIN`) | Tenant-scoped (`tenantId`) | `UpdateTenantMemberDto`: `role?`, `status?` (`ACTIVE`\|`INVITED`\|`SUSPENDED`), `branchId?` (UUID \| null) | Updated `TenantMember` (`200`) | 400, 403 non-OWNER, 404 | Yes (`phase4-6`) |

**Confirmed Absent Endpoints (do NOT invent or simulate):**
- No `GET /api/v1/branches/:branchId` operational detail endpoint (operational branch metadata comes from `GET /cafes/:cafeId/branches`; performance detail comes from `GET /dashboard/branches/:branchId` for `OWNER`/`SUPER_ADMIN`).
- No `DELETE /api/v1/branches/:branchId` endpoint.
- No search, status filter, or sort query parameters on `GET /cafes/:cafeId/branches` or `GET /dashboard/branches`.

---

## 3. Verified Authorization Matrix (Confirmed Facts)

| Capability | `SUPER_ADMIN` (valid `X-Tenant-Id`) | `OWNER` | Tenant-wide `MANAGER` (`branchId = null`) | Branch-locked `MANAGER` (`branchId != null`) | `CASHIER` | `USER` (non-member) |
| --- | --- | --- | --- | --- | --- | --- |
| List branches (`GET /cafes/:cafeId/branches`) | All in cafe | All in cafe | All in cafe | Assigned branch only | Assigned branch only (API); UI route denied | 403 |
| View branch performance list (`GET /dashboard/branches`) | Allowed | Allowed | **403 Forbidden** | **403 Forbidden** | **403 Forbidden** | 403 |
| View branch detail & performance (`GET /dashboard/branches/:branchId`) | Allowed | Allowed | **403 Forbidden** | **403 Forbidden** | **403 Forbidden** | 403 |
| View cashier performance (`GET /dashboard/branches/:branchId`) | Allowed | Allowed | **403 Forbidden** | **403 Forbidden** | **403 Forbidden** | 403 |
| View recent purchases (`GET /dashboard/branches/:branchId`) | Allowed | Allowed | **403 Forbidden** | **403 Forbidden** | **403 Forbidden** | 403 |
| Create branch (`POST /cafes/:cafeId/branches`) | Allowed | Allowed | Allowed (active cafe) | **403 Forbidden** | **403 Forbidden** | 403 |
| Update branch metadata (`PATCH /branches/:branchId`) | Allowed | Allowed | Allowed | Allowed (own branch only; other branches 403) | **403 Forbidden** | 403 |
| Change branch status (`PATCH /branches/:branchId` `{ status }`) | Allowed | Allowed | **Currently Allowed (200) — Security Gap!** | **Currently Allowed on own branch (200) — Security Gap!** | **403 Forbidden** | 403 |
| List staff (`GET /tenants/:tenantId/members`) | All tenant staff | All tenant staff | All tenant staff | Own branch staff only | **403 Forbidden** | 403 |
| Add staff (`POST /tenants/:tenantId/members`) | Any role | Any role | `MANAGER`/`CASHIER` only (no `OWNER`) | `CASHIER` for own branch only | **403 Forbidden** | 403 |
| Update staff (`PATCH /tenants/:tenantId/members/:memberId`) | Allowed | Allowed | **403 Forbidden** | **403 Forbidden** | **403 Forbidden** | 403 |

### Confirmed Backend Authorization Gaps Identified
1. **`PATCH /api/v1/branches/:branchId` status mutation (`apps/api/src/modules/branches/branches.service.ts:165-198`):**
   - `BranchesService.update` calls `staffAuth.assertBranchAccess(..., { requireActive: false })` and applies `dto.status` with **no role check** distinguishing `OWNER`/`SUPER_ADMIN` from `MANAGER`.
   - Consequently, both a tenant-wide `MANAGER` and a **branch-locked `MANAGER`** can set `status: "INACTIVE"` on a branch (halting all POS purchases, check-ins, and reward redemptions at that branch).
   - **Recommendation:** Decide before Phase 6.2.5 whether branch `status` changes should be restricted to `OWNER`/`SUPER_ADMIN` (matching Phase 6.2.4.1 `AUD-6.2.4-H1` for Cafe status) or also permitted for tenant-wide `MANAGER`, and enforce it at the backend (`BranchesService.update`) if restricted.

---

## 4. Performance Data & Currency Safety Audit (Confirmed Facts)

Inspected `DashboardService.getOwnerBranches` (`dashboard.service.ts:283–475`), `getOwnerBranchDetail` (`477–605`), and `computeCashierActivity` (`1271–1365`):

| Metric / Dataset | Endpoint(s) | Scope | Date Filterable? | Currency Metadata? | Safe to Display? |
| --- | --- | --- | --- | --- | --- |
| `statistics.totalPurchases` (completed) | `/dashboard/branches`, `/dashboard/branches/:id` | Branch | Yes (`createdAt`) | N/A (integer count) | **YES** |
| `statistics.totalPointsEarned` | `/dashboard/branches`, `/dashboard/branches/:id` | Branch | Yes (`createdAt`) | N/A (integer points) | **YES** |
| `statistics.totalRefunds` | `/dashboard/branches`, `/dashboard/branches/:id` | Branch | Yes (`createdAt`) | N/A (integer count) | **YES** |
| `statistics.confirmedVisits` | `/dashboard/branches`, `/dashboard/branches/:id` | Branch | Yes (`confirmedAt`) | N/A (integer count) | **YES** |
| `statistics.totalRedemptions` | `/dashboard/branches`, `/dashboard/branches/:id` | Branch | Yes (`redeemedAt`) | N/A (integer count) | **YES** |
| `statistics.totalPointsRedeemedAtBranch` / `totalPointsRedeemed` | `/dashboard/branches` / `:id` | Branch | Yes (`redeemedAt`) | N/A (integer points) | **YES** |
| `statistics.totalRevenue` | `/dashboard/branches`, `/dashboard/branches/:id` | Branch | Yes (`createdAt`) | **NO** (ungrouped `_sum.amount`) | **NO — OMIT** (multi-currency unsafe) |
| `statistics.totalRefundedAmount` | `/dashboard/branches`, `/dashboard/branches/:id` | Branch | Yes (`createdAt`) | **NO** (ungrouped `_sum.amount`) | **NO — OMIT** (multi-currency unsafe) |
| `staffPerformance[]`: `fullName`, `role`, `status`, `purchasesProcessed` | `/dashboard/branches` | Branch (`TenantMember.branchId`) | Yes (`createdAt`) | N/A (integer count) | **YES** |
| `staffPerformance[].revenueProcessed` | `/dashboard/branches` | Branch | Yes (`createdAt`) | **NO** (ungrouped `_sum.amount`) | **NO — OMIT** |
| `cashierPerformance[]`: `fullName`, `purchasesProcessed`, `redemptionsProcessed`, `visitsConfirmed` | `/dashboard/branches/:id` | Branch | Yes | N/A (integer counts) | **YES** |
| `cashierPerformance[].revenueProcessed` | `/dashboard/branches/:id` | Branch | Yes (`createdAt`) | **NO** (ungrouped `_sum.amount`) | **NO — OMIT** |
| `recentPurchases[]`: `amount`, `currency`, `pointsEarned`, `status`, `createdAt`, `customer`, `cashier` | `/dashboard/branches/:id` | Branch | Yes (`createdAt`, `recentLimit` 1..50) | **YES (`p.currency` per row)** | **YES** (via `formatMonetaryAmount(p.amount, p.currency)`) |
| `qualifyingPurchases` | **NOT RETURNED** by branch endpoints | — | — | — | **DO NOT DISPLAY** (unsupported) |

**Currency Safety Conclusion:** Consistent with Phase 6.2.2 and Phase 6.2.3, all ungrouped monetary sums (`totalRevenue`, `totalRefundedAmount`, `revenueProcessed`) MUST be omitted from the UI with an explicit bilingual currency-safety notice. Only per-row `recentPurchases` carry an explicit ISO `currency` code and may be rendered with `formatMonetaryAmount`.

---

## 5. Frontend Experience Plan (Recommendations)

### 5.1 Route Architecture
1. **`/dashboard/branches`** (`RoleGuard`: `allowedTenantRoles={['OWNER', 'MANAGER']}`, `allowSuperAdmin`, `enforcePathRules`):
   - **For `OWNER` / `SUPER_ADMIN` (with active tenant):** Tabbed workspace (`Tabs` component):
     - **Tab 1 — Branch Management:** Cafe selector (active cafes for operational listing via `GET /cafes/:cafeId/branches` with `PaginationControls`), branch list `DataTable` (Name, Public Code, Status, Address, Geofence/GPS badge, Actions: View Performance link → `/dashboard/branches/[branchId]`, Quick Details Drawer, Edit), Create Branch button & modal (`CreateBranchDto` with all supported GPS/check-in fields & strict validation), Edit Branch modal (`UpdateBranchDto` + `ConfirmDialog` for status changes).
     - **Tab 2 — Branch Performance Comparison:** Backed by `GET /dashboard/branches` with Cafe filter (**All Cafes** or specific Cafe UUID), `DateRangeFilter` (`daily`, `weekly`, `monthly`, `custom` + IANA timezone), `PaginationControls`, non-monetary comparison `DataTable` (`totalPurchases`, `confirmedVisits`, `totalRedemptions`, `totalRefunds`, `totalPointsEarned`, `totalPointsRedeemedAtBranch`, staff count), optional Recharts `BarChart` comparing returned page branches on integer activity metrics, currency-safety notice, and direct click-through to `/dashboard/branches/[branchId]`.
     - **Tab 3 — Staff Management (Preserved & Hardened):** Backed by existing `/tenants/:tenantId/members` endpoints, clearly distinguishing **Branch-Assigned Staff** (`m.branch !== null`) from **Tenant-Wide Staff** (`m.branch === null`), with `PaginationControls` and existing `OWNER`/`MANAGER` role rules.
   - **For `MANAGER` (Tenant-wide & Branch-locked):**
     - **Performance tab is hidden** (backend denies `GET /dashboard/branches` with 403).
     - **Tenant-wide `MANAGER`:** Sees Branch Management (can create branches in active cafes and edit branch metadata) + Staff Management (can list staff and add `MANAGER`/`CASHIER`, cannot edit existing staff).
     - **Branch-locked `MANAGER`:** Sees read-only scope banner, sees ONLY their assigned branch (no Create Branch button), can edit their assigned branch's metadata (status change gated per §9 Open Question #1), and in Staff Management sees only their branch's staff and can add `CASHIER` to their own branch only.
   - **For `SUPER_ADMIN` without active tenant:** Tenant-selection `EmptyState` linking to `/admin/tenants`, zero API calls.
2. **`/dashboard/branches/[branchId]`** (`RoleGuard`: `allowedTenantRoles={['OWNER']}`, `requiredPermissions={[Permission.OWNER_BRANCHES_READ]}`, `allowSuperAdmin`, `enforcePathRules`):
   - Backed by `GET /dashboard/branches/:branchId` (`OwnerBranchDetailResponse`) + optional operational metadata lookup via `GET /cafes/:cafeId/branches` (for GPS/check-in settings if needed, since `getOwnerBranchDetail` returns `id, cafeId, name, address, status, createdAt, cafe` without GPS columns).
   - **Header:** Back to `/dashboard/branches`, Branch Name, Cafe Name, `StatusBadge`, `DateRangeFilter` + timezone + `recentLimit` selector (10 / 25 / 50), Refresh.
   - **KPI Strip:** 6 verified non-monetary `StatCard`s (`totalPurchases`, `confirmedVisits`, `totalRedemptions`, `totalPointsEarned`, `totalPointsRedeemed`, `totalRefunds`) + explicit currency-safety notice.
   - **Cashier Performance:** `DataTable` (and optional Recharts `BarChart` when `cashierPerformance.length > 0`) showing `fullName`, `purchasesProcessed`, `redemptionsProcessed`, `visitsConfirmed` (omitting ungrouped `revenueProcessed`).
   - **Recent Purchases:** `DataTable` showing `customer.fullName`, `cashier.fullName`, `formatMonetaryAmount(amount, currency)`, `pointsEarned`, `StatusBadge(status)`, `formatTimestamp(createdAt)`.
   - **States:** UUID validation guard on `branchId` param (rejects malformed URL param before firing API call), loading skeletons, empty states, 404/error banner with Retry.

---

## 6. Tenant & Branch Context Safety Risks (Confirmed Analysis)

1. **Tenant Switch Isolation:** Switching `activeTenantId` must synchronously reset pagination, active tab filters (`selectedCafeFilter`), close all modals/drawers, abort in-flight `useApiQuery` requests, and clear `branches`/`staff` state. On `/dashboard/branches/[branchId]`, a tenant switch makes the URL's `branchId` invalid for the new tenant — `GET /dashboard/branches/:branchId` will return `404`, which must be handled gracefully with a link back to `/dashboard/branches` (never retaining old tenant data).
2. **Cafe Switch & AuthProvider Sync:** Creating or deactivating a branch on `/dashboard/branches` must refresh `AuthProvider`'s branch list (either via `refreshCafes({ throwOnError: true })` or a small public `refreshBranches()` helper) so the sidebar branch selector immediately reflects the new/deactivated branch and clears `selectedBranchId` if the active branch became `INACTIVE`.
3. **Branch-Locked Manager Safety:** Must never be allowed to select another cafe or branch, nor invoke `POST /cafes/:cafeId/branches` or `GET /dashboard/branches*`.
4. **All-Cafes Semantics:** On the Branch Performance tab, `OWNER` defaults to **All Cafes** (`cafeId` omitted from `GET /dashboard/branches`). On the Branch Management tab, operational `GET /cafes/:cafeId/branches` requires a specific `cafeId` — if `OWNER` is in "All Cafes" mode, the page should let them pick an active cafe from `cafes` (without forcing a global `AuthProvider` switch if avoidable, or clearly defaulting the local Cafe selector to the first `ACTIVE` cafe).
5. **Stale Async Responses:** Every list, detail, and staff query must use `useApiQuery` (which aborts on unmount/scope change and uses monotonic sequence numbers) or equivalent `AbortController` + `seqRef` protection.

---

## 7. Testing Strategy (Pre-Implementation Requirements)

1. **Backend Authorization & Validation Tests (if §9 Blocker #1 is approved for backend fix):**
   - DB-backed E2E tests for `PATCH /branches/:branchId` status authorization across `OWNER`, `SUPER_ADMIN`, tenant-wide `MANAGER`, branch-locked `MANAGER`, `CASHIER`, and non-member `USER` (asserting HTTP status + DB state).
   - Coordinate/range validation tests (`latitude` -90..90, `longitude` -180..180, `geofenceRadius` 50..5000, check-in tuning bounds).
2. **Frontend Unit & Validation Tests:**
   - Pure validation unit tests (`branch-validation.test.ts`) for `CreateBranchDto` / `UpdateBranchDto` bounds, optional coordinate pairs, exact payload construction, and unauthorized `status` omission.
   - `dashboard-api.test.ts` contract assertions for `buildOwnerBranchesPath`, `buildOwnerBranchDetailPath`, `createBranch`, `updateBranch`.
3. **Frontend Component & Integration Tests:**
   - `OWNER` & `SUPER_ADMIN` branch listing, pagination, creation (including plan-limit 403 error display), editing, status change `ConfirmDialog`, performance comparison tab, and `/dashboard/branches/[branchId]` detail page.
   - Tenant-wide `MANAGER` (management + staff, no performance tab, no staff edit).
   - Branch-locked `MANAGER` (read-only single branch, no create branch, cashier-only staff add for own branch).
   - `CASHIER` denial on `/dashboard/branches` and `/dashboard/branches/[branchId]`; `MANAGER` denial on `/dashboard/branches/[branchId]`.
   - `SUPER_ADMIN` without active tenant (0 API calls).
   - Date-range & timezone validation (`daily`/`weekly`/`monthly`/`custom`, invalid range blocks request).
   - Currency safety verification (ungrouped `totalRevenue`/`totalRefundedAmount`/`revenueProcessed` never rendered; `recentPurchases` rendered with per-row `currency`).
   - Duplicate submission prevention, API error + retry, mutation success + context refresh failure warning toast.
   - Deterministic deferred-promise race-condition tests (tenant switch, cafe switch, stale detail response).
4. **Quality Gates:** `npm run web:test`, `npm run web:typecheck`, `npm run web:build`, plus `npm run api:test` and `npm run api:test:e2e` if any backend auth hardening is authorized.

---

## 8. Recommended Subphase Sequence

| Subphase | Scope | Likely Files | Dependencies | Acceptance Criteria | Primary Risks |
| --- | --- | --- | --- | --- | --- |
| **6.2.5.0 (Optional Backend Pre-Step)** | Restrict `PATCH /branches/:branchId` `status` changes (if decided in §9 #1) | `apps/api/src/modules/branches/branches.service.ts`, new branch unit/E2E tests | Decision on §9 Open Question #1 | Unauthorized roles get `403` with DB unchanged; full API unit + E2E green | Breaking any legacy test expecting manager status toggle |
| **6.2.5.1 — Operational Branch Management & Validation** | Pure `branch-validation.ts`, `CreateBranchModal`, `EditBranchModal` (with GPS/check-in fields & `ConfirmDialog`), `BranchDetailDrawer`, `BranchManagementTab` replacing legacy `branches/page.tsx` operational section, `AuthProvider` branch refresh sync | `apps/web/src/lib/branch-validation.ts`, `apps/web/src/components/branches/*`, `apps/web/src/app/dashboard/branches/page.tsx`, `apps/web/src/providers/auth-provider.tsx` | Phase 6.2.4.1 accepted | Full CRUD with validation, pagination, role scoping, RTL/LTR, Light/Dark, AuthProvider sync, honest toasts | Preserving existing Staff Management without regression |
| **6.2.5.2 — Owner Branch Performance Comparison Tab** | `BranchPerformanceTab` backed by `GET /dashboard/branches`, Cafe filter (All Cafes), `DateRangeFilter`, comparison table + Recharts bar chart, currency-safety notice | `apps/web/src/components/branches/branch-performance-tab.tsx`, `branch-comparison-chart.tsx` | 6.2.5.1 | `OWNER`/`SUPER_ADMIN` only; zero ungrouped revenue rendered; date/timezone/UUID validated | Ensuring `MANAGER` never triggers `/dashboard/branches` |
| **6.2.5.3 — Owner Branch Detail Page (`/dashboard/branches/[branchId]`)** | Dedicated detail route with `RoleGuard` (`OWNER` + `OWNER_BRANCHES_READ`), KPI cards, Cashier Performance table/chart, Recent Purchases table with per-row currency, `DateRangeFilter` + `recentLimit` | `apps/web/src/app/dashboard/branches/[branchId]/page.tsx`, `apps/web/src/components/branches/branch-detail-page.tsx` | 6.2.5.2 | Validated UUID param; `MANAGER`/`CASHIER` denied; currency-safe; tenant switch safe; race-condition tested | Handling 404 cleanly on tenant switch |
| **6.2.5.4 — Hardened Staff Tab & Full Verification** | Modularize existing Staff section into `BranchStaffTab` (branch-scoped vs tenant-wide badges, pagination, `RoleGuard`-consistent `isPlatformAdmin`/`isOwner`/`isBranchLocked`), full regression + race tests | `apps/web/src/components/branches/branch-staff-tab.tsx`, test suites | 6.2.5.1–6.2.5.3 | All unit/component/race tests pass; `web:typecheck` & `web:build` green | Preserving `AUD-002` branch-locked manager cashier-only rule |

---

## 9. Open Questions & Blockers (Require Decision Before Implementation)

1. **BLOCKER (Security — Backend Authorization):** Should `PATCH /api/v1/branches/:branchId` with `{ status: "ACTIVE" | "INACTIVE" }` be restricted in the backend (`BranchesService.update`) to `OWNER` / `SUPER_ADMIN` (consistent with Phase 6.2.4.1 `AUD-6.2.4-H1` for Cafe status), or should tenant-wide `MANAGER` be allowed to toggle branch status while blocking branch-locked `MANAGER`?
   - *Recommendation:* Restrict branch `status` changes to `OWNER` / `SUPER_ADMIN` (or at minimum reject branch-locked `MANAGER` from deactivating their own branch) via a small backend pre-step (`6.2.5.0`) before frontend implementation.
2. **Coordinate Pairing Validation:** `CreateBranchDto` / `UpdateBranchDto` validate `latitude` and `longitude` independently (`@IsLatitude`, `@IsLongitude`). Should the frontend require both `latitude` and `longitude` together when either is entered (to avoid half-configured GPS coordinates)?
   - *Recommendation:* Yes — validate paired coordinates in `branch-validation.ts` (both empty or both valid).
3. **Staff Management Scope in Phase 6.2.5:** The existing `/dashboard/branches` page already includes the Tenant Staff Management table and modals (`/tenants/:tenantId/members`). Should Phase 6.2.5 preserve and modularize Staff Management as a third tab on `/dashboard/branches`, or keep it minimal until a dedicated Staff phase?
   - *Recommendation:* Preserve and modularize it as a clean tab on `/dashboard/branches` so zero existing functionality regresses while fixing its `SUPER_ADMIN` / `isBranchLocked` bugs.
4. **Multi-Currency Revenue in Branch Performance:** Backend `GET /dashboard/branches` and `GET /dashboard/branches/:branchId` do not group revenue by currency. Confirm we should continue omitting `totalRevenue`, `totalRefundedAmount`, and `revenueProcessed` with a currency-safety notice (same policy as Phases 6.2.2 and 6.2.3).
