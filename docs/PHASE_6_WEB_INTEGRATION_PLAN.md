# Cafe Loyalty Platform — Phase 6: Web Dashboard Integration Plan (Pre-Implementation Audit)

**Document Status:** Pre-Implementation Audit & Architecture Plan (No code modified)  
**Audit Date:** 2026-12-04  
**Backend Baseline:** Phase 5 & Phase 5.1 (Independent Audit Verdict: PASS — 50/50 unit, 80/80 E2E, 8/8 Phase 5.1 E2E)  
**Overall Readiness Status:** **READY WITH BLOCKERS**

---

## 1. Repository Findings

### 1.1 Monorepo Structure

The repository is a two-app npm monorepo orchestrated via root scripts in `package.json`:

| Path | Role | Runtime / Tooling |
|---|---|---|
| `apps/api` | Multi-tenant NestJS REST API (`/api/v1`) | NestJS, Prisma ORM, PostgreSQL, Swagger (`/api/docs`) |
| `apps/web` | Web Dashboard Console | Next.js `15.5.29` (App Router), React `19`, TypeScript `5.7.3` (`strict: true`), Tailwind CSS `v4` |
| `docs/` | Specifications, Phase 5/5.1 plans, permission matrix & audit reports | Markdown |
| `docker-compose.yml` | Local PostgreSQL database service | Docker Compose |

- **No shared `packages/` workspace exists.** API types in `apps/web/src/types/api.ts` are maintained manually and currently do **not** include any Phase 5 response types (`/platform-admin/*`, `/dashboard/*`, `/manager/*`).

### 1.2 `apps/web` Dependencies, Configuration & Readiness

- **Installed dependencies (`apps/web/package.json`):** `next` (`^15.5.29`), `react` (`^19.0.0`), `react-dom` (`^19.0.0`), `lucide-react` (`^0.475.0`), `recharts` (`^2.15.1`), `qrcode.react` (`^4.2.0`), `tailwindcss` (`^4.0.0`), `@tailwindcss/postcss` (`^4.0.0`), `typescript` (`^5.7.3`).
- **Port & API Base:** Runs on `http://localhost:3001` (`next dev -p 3001`), configured via `NEXT_PUBLIC_API_URL` (default `http://localhost:3000/api/v1` in `apps/web/.env.example`).
- **Typecheck Status:** `npm run web:typecheck` (`tsc --noEmit`) passes cleanly with 0 errors.
- **Testing Status:** **No test runner or test suite exists in `apps/web`** (no Vitest, Jest, React Testing Library, or Playwright).
- **Internationalization & Theme (Already Implemented):**
  - `AppPreferencesProvider` (`apps/web/src/providers/app-provider.tsx`) supports bilingual Arabic/English (`ar` default, `dir="rtl"` / `dir="ltr"`) via `t(ar, en)` and Light/Dark theme toggling persisted in `localStorage` (`cl_locale`, `cl_theme`).
  - `apps/web/src/app/layout.tsx` loads Google Fonts `Cairo` (Arabic + Latin) and `Inter` (Latin).
  - `apps/web/src/app/globals.css` defines semantic CSS variables (`--bg`, `--surface`, `--surface-muted`, `--border`, `--primary`, `--primary-light`, `--primary-fg`, `--accent`, `--text-primary`, `--text-secondary`, `--success`, `--warning`, `--error`) for light and `.dark` modes, plus `@media print` `.no-print` rules.
- **Existing Design System (`apps/web/src/components/ui/primitives.tsx`):**
  - Reusable primitives: `Button`, `StatusBadge`, `StatCard`, `PageHeader`, `EmptyState`, `ErrorBanner`, `LoadingSkeleton`, `Modal`, `Drawer`, `ConfirmDialog`.
  - **Missing primitives needed for Phase 6:** `DataTable` (responsive table with sorting/empty/loading), `PaginationControls`, `DateRangeFilter` (period presets + custom `from`/`to` + browser IANA timezone), `FilterBar`, `Select`/`Input` form controls, `Tabs`, `Toast` notifications, and `RoleBadge`.
- **Existing Routes & UI (`apps/web/src/app/`):**
  - `/` — Public marketing landing page.
  - `/login`, `/register` — Authentication pages (`register` creates user + tenant + cafe + main branch sequentially).
  - `/dashboard` — Legacy overview page calling operational endpoints (`/visits/stats/cafe/:id`, `/memberships/cafe/:id?limit=1`, `/purchases/cafe/:id?limit=5`, `/rewards/cafe/:id?limit=50`). **Does NOT call any Phase 5 `/dashboard/*`, `/manager/*`, or `/platform-admin/*` endpoints.**
  - `/dashboard/customers`, `/dashboard/purchases`, `/dashboard/loyalty`, `/dashboard/qr`, `/dashboard/branches` — Operational CRUD/POS pages wired to pre-Phase 5 endpoints.
- **Critical Gaps in Current `apps/web`:**
  1. **Zero Platform Admin UI:** No `/admin/*` routes, layout, or API integration. A `SUPER_ADMIN` with no `tenantMemberships` lands on `/dashboard` and sees `"No Active Cafe Yet"`.
  2. **Zero Manager-Specific Dashboard UI:** No `/manager/*` routes or branch-locked experience.
  3. **No Role-Based Route Protection or Permission-Aware Navigation:** `apps/web/src/app/dashboard/layout.tsx` only checks `if (!loading && !user) router.replace('/login')`. `AppShell` renders all 6 navigation items to every authenticated user (including `CASHIER`, `MANAGER`, `SUPER_ADMIN`, and plain `USER` customers).
  4. **Inactive Tenant Selection Edge Case:** `AuthProvider.refreshSession` selects `memberships[0]` without checking `m.status === 'ACTIVE'` or `m.tenant.status === 'ACTIVE' || 'TRIAL'`.
  5. **No Global Session-Expiry Redirect:** When `tryRefreshToken()` fails in `apps/web/src/services/api.ts`, `clearStoredSession()` runs, but `AuthProvider` is not notified to clear `user` state and redirect to `/login`.

### 1.3 `apps/api` Architecture, Guards & CORS

- **Global Prefix:** `/api/v1` (`apps/api/src/main.ts`).
- **Global Pipes:** `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })`. Extra/unknown query or body properties are rejected with `400 Bad Request`.
- **Global Guards (`apps/api/src/app.module.ts`):**
  1. `ThrottlerGuard` (PostgreSQL-backed rate limiting by default: 100 req/min global; tighter limits on `/auth/*`, `/visits/*`, `/qr/*`).
  2. `CsrfGuard` (Double-submit cookie validation `cl_csrf` vs `X-CSRF-Token` on `POST`/`PATCH`/`PUT`/`DELETE` whenever auth cookies are present; cannot be bypassed on `/auth/refresh` or `/auth/logout`).
  3. `JwtAuthGuard` (Deny-by-default; extracts JWT from `Authorization: Bearer` header or `cl_access` `HttpOnly` cookie; validates active `User` in DB on every request).
- **Route-Level Authorization Guards:**
  - `TenantIsolationGuard`: Requires valid UUID `X-Tenant-Id` header (or `:tenantId` param), verifies `Tenant.status IN ('ACTIVE', 'TRIAL')` and `deletedAt: null`, attaches `req.tenantId`, `req.tenantRole`, and `req.staffBranchId`. `SUPER_ADMIN` gets `req.tenantRole = 'SUPER_ADMIN'`.
  - `RolesGuard`: Enforces `@PlatformRoles(...)` and `@TenantRoles(...)`. `SUPER_ADMIN` bypasses tenant role checks.
  - `PermissionsGuard`: Enforces `@RequirePermissions(...)` against `resolveRolePermissions(platformRole, tenantRole)` in `apps/api/src/common/authorization/permissions.ts`.
  - `AuthorizationPolicyService`: Server-side validation of `cafeId`/`branchId` ownership (`resolveOwnerScope`) and strict branch locking for branch-assigned `MANAGER` (`resolveManagerScope`).
- **CORS (`apps/api/src/main.ts`):**
  - `origin`: `CORS_ORIGIN` (default `http://localhost:3001`), `credentials: true`.
  - `allowedHeaders`: `['Content-Type', 'Authorization', 'X-Tenant-Id', 'X-CSRF-Token']`.
  - `exposedHeaders`: `['X-CSRF-Token']`.
- **Exception Format (`AllExceptionsFilter`):** `{ statusCode, error, message, path, timestamp }`. Stack traces are never exposed in HTTP responses.

---

## 2. Existing API Inventory

All endpoints are prefixed with `/api/v1`.

### 2.1 Authentication & Health

| Method | Endpoint | Auth / Guard | Description |
|---|---|---|---|
| `GET` | `/health/live`, `/health/ready`, `/health` | `@Public()` | Liveness and PostgreSQL readiness probes |
| `POST` | `/auth/register` | `@Public()` | Register user; sets `cl_access`, `cl_refresh`, `cl_csrf` cookies + `X-CSRF-Token` header |
| `POST` | `/auth/login` | `@Public()` | Login via email/phone + password; sets auth & CSRF cookies |
| `POST` | `/auth/refresh` | `@Public()` + CSRF | Rotate refresh token cookie/body; re-issues cookies (`409` on concurrent tab rotation) |
| `POST` | `/auth/logout` | JWT + CSRF | Revoke current or all refresh tokens; clears cookies |
| `GET` | `/auth/me` | JWT | Returns `UserProfile` + `tenantMemberships[]` (`tenantId`, `role`, `status`, `branchId`, `tenant{id,name,slug,status}`) |

### 2.2 Platform Admin (`/api/v1/platform-admin/*` & Platform Stats)

All `/platform-admin/*` routes enforce `RolesGuard` + `PermissionsGuard` + `@PlatformRoles(PlatformRole.SUPER_ADMIN)`. No `X-Tenant-Id` header required.

| Method | Endpoint | Permission | Query Params / Body | Response Summary |
|---|---|---|---|---|
| `GET` | `/platform-admin/tenants` | `PLATFORM_TENANTS_READ` | `page`, `limit` (1–100), `search`, `status` (`ACTIVE\|SUSPENDED\|TRIAL\|CANCELLED`), `planCode` | Paginated `{ id, name, slug, status, createdAt, updatedAt, subscriptionPlan, owners[], counts{cafes, branches, staffMembers, customers} }` |
| `POST` | `/platform-admin/tenants` | `PLATFORM_TENANTS_MANAGE` | Body: `{ name, slug, planCode?, ownerIdentifier? }` | Created tenant with `subscriptionPlan` (audited) |
| `GET` | `/platform-admin/tenants/:tenantId` | `PLATFORM_TENANTS_READ` | `cafesPage`, `cafesLimit` (1–50), `branchesPage`, `branchesLimit` (1–50) | Tenant details, `subscriptionPlan`, `owners[]`, bounded `cafes[]` + `cafesMeta`, bounded `branches[]` + `branchesMeta`, `statistics{totalCafes, totalBranches, totalStaff, totalCustomers, activeRewards, totalPurchases, totalRevenue, totalRefunds, totalRefundedAmount}` |
| `PATCH` | `/platform-admin/tenants/:tenantId` | `PLATFORM_TENANTS_MANAGE` | Body: `{ name?, slug?, planCode? }` | Updated tenant (audited) |
| `PATCH` | `/platform-admin/tenants/:tenantId/status` | `PLATFORM_TENANTS_MANAGE` | Body: `{ status, reason? }` | Updated tenant status (audited) |
| `GET` | `/platform-admin/tenants/:tenantId/activity` | `PLATFORM_TENANTS_READ` | `page`, `limit` | Paginated tenant audit logs with `actor{id, fullName, email, platformRole}` |
| `GET` | `/platform-admin/cafes` | `PLATFORM_CAFES_READ` | `page`, `limit`, `search`, `tenantId`, `status` (`ACTIVE\|INACTIVE\|SUSPENDED`) | Paginated cafes with `tenant`, `loyaltyProgramStatus`, `statistics{branchesCount, customersCount, activeRewardsCount, totalPurchases, totalRevenue}` |
| `GET` | `/platform-admin/cafes/:cafeId` | `PLATFORM_CAFES_READ` | — | Cafe details, `tenant`, `branches[]`, `loyaltyPrograms[]`, `loyaltyRule`, `statistics{totalBranches, totalCustomers, activeRewards, totalPurchases, totalRevenue, totalRefunds, totalRefundedAmount, totalPointsIssued, totalPointsRedeemed, totalRedemptions}` |
| `PATCH` | `/platform-admin/cafes/:cafeId` | `PLATFORM_CAFES_MANAGE` | Body: `{ name?, description?, logoUrl? }` | Updated cafe metadata (audited) |
| `PATCH` | `/platform-admin/cafes/:cafeId/status` | `PLATFORM_CAFES_MANAGE` | Body: `{ status, reason? }` | Updated cafe status (audited) |
| `GET` | `/platform-admin/branches` | `PLATFORM_BRANCHES_READ` | `page`, `limit`, `search`, `tenantId`, `cafeId`, `status` (`ACTIVE\|INACTIVE`) | Paginated branches with `tenant`, `cafe`, `statistics{assignedStaffCount, totalPurchases, totalRevenue}` |
| `GET` | `/platform-admin/branches/:branchId` | `PLATFORM_BRANCHES_READ` | — | Branch details, geo/geofence, `tenant`, `cafe`, `assignedStaff{managers[], cashiers[]}`, `statistics{totalPurchases, totalRevenue, totalPointsEarned, totalRefunds, totalRefundedAmount, confirmedVisits, totalRedemptions}` |
| `PATCH` | `/platform-admin/branches/:branchId/status` | `PLATFORM_BRANCHES_MANAGE` | Body: `{ status, reason? }` | Updated branch status (audited) |
| `GET` | `/platform-admin/audit-logs` | `PLATFORM_AUDIT_READ` | `page`, `limit`, `tenantId`, `actorId`, `action`, `entityType`, `status` (`SUCCESS\|FAILURE`), `from`, `to`, `timezone` | Paginated audit logs with `actor`, `tenant`, `metadata`, `ipAddress`, `createdAt` |
| `GET` | `/visits/stats/platform` | `SUPER_ADMIN` (`RolesGuard`) | — | `{ totalInitiatedVisits, totalConfirmedVisits, uniqueCustomers, activeCafesWithConfirmedVisits, visitsByCafe[], activityByPeriod{day, week, month} }` |

### 2.3 Cafe Owner Dashboard (`/api/v1/dashboard/*`)

All routes enforce `TenantIsolationGuard` (`X-Tenant-Id` required) + `RolesGuard` (`@TenantRoles(TenantRole.OWNER)`) + `PermissionsGuard`. (`SUPER_ADMIN` may also access with explicit `X-Tenant-Id`).

| Method | Endpoint | Permission | Query Params | Response Summary |
|---|---|---|---|---|
| `GET` | `/dashboard/overview` | `OWNER_DASHBOARD_READ` | `cafeId?` | `{ scope{tenantId, cafeId}, metrics{totalCafes, totalBranches, totalCustomers, activeLoyaltyPrograms, totalPointsIssued, totalPointsRedeemed, totalActiveRewards, totalPurchases, totalRevenue, totalRefunds, totalRefundedAmount}, recentActivity[10], recentPurchases[10] }` |
| `GET` | `/dashboard/analytics` | `OWNER_ANALYTICS_READ` | `period` (`daily\|weekly\|monthly\|custom`), `from?`, `to?`, `timezone?`, `cafeId?`, `branchId?` | `{ scope, range, summary{completedPurchases, refundedPurchases, totalRevenue, totalRefundedAmount, newCustomers, pointsEarned, pointsRedeemed, rewardRedemptions}, purchaseTrends[], customerGrowth[], pointsTrends[], rewardRedemptionTrends[], branchPerformance[], loyaltyProgramPerformance[] }` |
| `GET` | `/dashboard/branches` | `OWNER_BRANCHES_READ` | `page`, `limit`, `cafeId?`, `period?`, `from?`, `to?`, `timezone?` | Paginated branches with `cafe`, `statistics{totalPurchases, totalRevenue, totalPointsEarned, totalRefunds, totalRefundedAmount, confirmedVisits, totalRedemptions, totalPointsRedeemedAtBranch}`, `staffPerformance[]` |
| `GET` | `/dashboard/branches/:branchId` | `OWNER_BRANCHES_READ` | `period?`, `from?`, `to?`, `timezone?`, `recentLimit` (1–50, default 10) | `{ branch, range, statistics, cashierPerformance[], recentPurchases[] }` |
| `GET` | `/dashboard/activity` | `OWNER_ACTIVITY_READ` | `page`, `limit`, `action?`, `from?`, `to?`, `timezone?` | Paginated tenant audit logs with `actor{id, fullName}` |

### 2.4 Cafe Manager Dashboard (`/api/v1/manager/*`)

All routes enforce `TenantIsolationGuard` (`X-Tenant-Id` required) + `RolesGuard` (`@TenantRoles(OWNER, MANAGER)`) + `PermissionsGuard` + `AuthorizationPolicyService.resolveManagerScope`. Branch-assigned managers are strictly locked to `staffBranchId` (requesting any other `branchId` returns `403 Forbidden`).

| Method | Endpoint | Permission | Query Params | Response Summary |
|---|---|---|---|---|
| `GET` | `/manager/dashboard` | `MANAGER_DASHBOARD_READ` | `branchId?`, `period?`, `from?`, `to?`, `timezone?` | `{ scope{tenantId, cafeId, branchId, isBranchLocked}, branch, statistics{totalPurchases, totalRevenue, totalPointsEarned, totalRefunds, totalRefundedAmount, confirmedVisits, branchJoinedCustomers, totalRedemptions, totalPointsRedeemed}, loyaltyPerformance{activePrograms[], rewardRedemptions[]}, cashierActivity[], recentPurchases[10] }` |
| `GET` | `/manager/analytics` | `MANAGER_ANALYTICS_READ` | `branchId?`, `period?`, `from?`, `to?`, `timezone?` | `{ scope, range, summary, purchaseTrends[], customerGrowth[], pointsTrends[], rewardRedemptionTrends[], cashierActivity[], rewardRedemptionStats[] }` |
| `GET` | `/manager/activity` | `MANAGER_ACTIVITY_READ` | `page`, `limit`, `branchId?`, `from?`, `to?`, `timezone?` | Paginated purchase/refund activity feed `{ id, type, branchId, branchName, amount, currency, pointsEarned, status, customer, cashier, createdAt, refundedAt }` |

### 2.5 Operational Endpoints (Pre-Phase 5, Still Active)

| Module | Endpoints | Allowed Roles |
|---|---|---|
| **Tenants & Staff** | `POST /tenants`, `GET /tenants`, `GET /tenants/:tenantId/members`, `POST /tenants/:tenantId/members`, `PATCH /tenants/:tenantId/members/:memberId` | Create/List: JWT; List/Add Staff: `OWNER`/`MANAGER` (branch-scoped for branch managers); Update Staff: `OWNER` |
| **Cafes** | `POST /cafes`, `GET /cafes`, `GET /cafes/:cafeId`, `PATCH /cafes/:cafeId` | Create: `OWNER`; Read: `OWNER`/`MANAGER`/`CASHIER` (cafe-scoped); Update: `OWNER` or tenant-wide `MANAGER` |
| **Branches** | `POST /cafes/:cafeId/branches`, `GET /cafes/:cafeId/branches`, `PATCH /branches/:branchId` | Create: `OWNER` or tenant-wide `MANAGER`; Read: `OWNER`/`MANAGER`/`CASHIER` (branch-scoped); Update: `OWNER`/`MANAGER` |
| **Memberships** | `GET /memberships/cafe/:cafeId`, `GET /memberships/:membershipId`, `PATCH /memberships/:membershipId/status` | List: `OWNER`/`MANAGER`/`CASHIER`; Update Status: `OWNER`/`MANAGER` |
| **Visits** | `POST /visits/confirm`, `POST /visits/:visitId/cancel`, `GET /visits/cafe/:cafeId`, `GET /visits/stats/cafe/:cafeId` | Confirm/List: `OWNER`/`MANAGER`/`CASHIER`; Stats: `OWNER`/`MANAGER` (branch-scoped for branch manager) |
| **Purchases** | `POST /purchases`, `GET /purchases/cafe/:cafeId`, `GET /purchases/:purchaseId`, `POST /purchases/:purchaseId/refund` | Create/List: `OWNER`/`MANAGER`/`CASHIER`; Refund: `OWNER`/`MANAGER` |
| **Loyalty** | `POST /loyalty/programs`, `GET /loyalty/programs/cafe/:cafeId`, `PATCH /loyalty/programs/:programId`, `PATCH /loyalty/programs/:programId/status`, `GET /loyalty/customers/:customerId/cafe/:cafeId` | Manage: `OWNER`/`MANAGER`; Read: `OWNER`/`MANAGER`/`CASHIER` |
| **Rewards** | `POST /rewards`, `GET /rewards/cafe/:cafeId`, `PATCH /rewards/:rewardId`, `POST /rewards/redemptions/validate`, `POST /rewards/redeem`, `GET /rewards/redemptions/cafe/:cafeId` | Manage: `OWNER`/`MANAGER`; Validate/Redeem/List: `OWNER`/`MANAGER`/`CASHIER` |
| **QR** | `GET /qr/branches/:branchId`, `POST /qr/branches/:branchId/reissue`, `POST /qr/branches/:branchId/revoke`, `POST /qr/resolve-customer` | Read/Resolve: `OWNER`/`MANAGER`/`CASHIER`; Reissue/Revoke: `OWNER`/`MANAGER` |

---

## 3. Role-Based Page Map

Post-login landing routing is determined deterministically from `GET /api/v1/auth/me`:
- `platformRole === 'SUPER_ADMIN'` -> `/admin`
- Active `TenantMember.role === 'OWNER'` -> `/dashboard`
- Active `TenantMember.role === 'MANAGER'` -> `/manager`
- Active `TenantMember.role === 'CASHIER'` -> `/dashboard/purchases` (POS-focused operational shell)
- `platformRole === 'USER'` with no active `TenantMember` -> `/unauthorized` (clear message directing customer accounts to the mobile/customer experience, with sign-out button)

### 3.1 Platform Admin Console (`/admin/*`) — `SUPER_ADMIN` Only

| Route | Page | Capabilities | Readiness |
|---|---|---|---|
| `/admin` | Platform Overview | Platform visit KPIs, active tenant/cafe/branch totals, top cafes by visits, recent audit activity | **Partial** (full financial/user KPIs gated on GAP-01) |
| `/admin/tenants` | Tenant Management | Search, filter (`status`, `planCode`), paginate, create tenant, suspend/activate/update tenant | **Ready** |
| `/admin/tenants/[tenantId]` | Tenant Detail | Tenant stats, owners, paginated cafes & branches tabs, tenant audit activity, staff management via `X-Tenant-Id` | **Ready** |
| `/admin/cafes` | Cafe Directory | Cross-tenant search, filter (`tenantId`, `status`), paginate, view stats & loyalty status, edit metadata, suspend/activate | **Ready** |
| `/admin/cafes/[cafeId]` | Cafe Detail | Full cafe stats (revenue, points, redemptions), branches list, loyalty programs & rules | **Ready** |
| `/admin/branches` | Branch Directory | Cross-platform search, filter (`tenantId`, `cafeId`, `status`), paginate, activate/deactivate | **Ready** |
| `/admin/branches/[branchId]` | Branch Detail | Geo/geofence info, assigned managers & cashiers, branch operational & revenue stats | **Ready** |
| `/admin/audit-logs` | Platform Audit Logs | Filter by `tenantId`, `actorId`, `action`, `entityType`, `status`, date range (`from`/`to`/`timezone`), inspect metadata drawer | **Ready** |
| `/admin/users` | Platform Users & Memberships | Search/filter users, suspend/activate users, search cross-tenant customer memberships | **Blocked** (GAP-02, GAP-03) |

### 3.2 Cafe Owner Console (`/dashboard/*`) — `OWNER` (and `SUPER_ADMIN` with selected tenant)

| Route | Page | Capabilities | Readiness |
|---|---|---|---|
| `/dashboard` | Owner Overview | KPI cards (cafes, branches, customers, active programs/rewards, points issued/redeemed, purchases, revenue, refunds), recent activity & recent purchases, optional cafe filter | **Ready** |
| `/dashboard/analytics` | Owner Analytics | Date range (`daily`/`weekly`/`monthly`/`custom` + timezone), cafe/branch filters, time-series charts (revenue/purchases, customer growth, points earned/redeemed/expired/refunded, redemptions), loyalty program performance table, branch comparison chart | **Ready** |
| `/dashboard/branches` | Branch Comparison & Management | Paginated branch performance table (revenue, purchases, visits, redemptions, refunds, staff performance), branch CRUD, staff management | **Ready** |
| `/dashboard/branches/[branchId]` | Branch Detail | Single-branch KPIs, date range filter, cashier performance leaderboard, recent purchases | **Ready** |
| `/dashboard/activity` | Tenant Activity & Audit Log | Paginated tenant audit log with action & date range filters | **Ready** |
| `/dashboard/customers` | Customers & Memberships | Existing operational page (refactored with permission guards & typed client) | **Ready** |
| `/dashboard/purchases` | Purchases & POS | Existing operational page (record purchase, refund) | **Ready** |
| `/dashboard/loyalty` | Loyalty & Rewards | Existing operational page (programs, rewards, redemptions) | **Ready** |
| `/dashboard/qr` | QR Management | Existing operational page (view, print, reissue, revoke branch QR) | **Ready** |

### 3.3 Manager Console (`/manager/*`) — `MANAGER` (Branch-Locked or Tenant-Wide) & `OWNER`

| Route | Page | Capabilities | Readiness |
|---|---|---|---|
| `/manager` | Manager Branch Dashboard | Branch KPIs (purchases, revenue, refunds, confirmed visits, joined customers, redemptions, points), active loyalty programs, reward breakdown, cashier activity, recent purchases. Branch selector shown **only** when `scope.isBranchLocked === false`. | **Ready** |
| `/manager/analytics` | Manager Analytics | Time-series charts (purchases/revenue, customer growth, points, redemptions), cashier activity & reward redemption stats, date range & timezone controls | **Ready** |
| `/manager/activity` | Branch Activity Feed | Paginated purchase/refund activity feed + tabs for branch visits (`GET /visits/cafe/:cafeId`) and redemptions (`GET /rewards/redemptions/cafe/:cafeId`) | **Ready** |
| `/manager/operations/*` (or shared `/dashboard/purchases`, `/customers`, `/qr`, `/loyalty`) | Operational Tools | Branch-scoped POS, visit confirmation, customer lookup, reward redemption, QR display (respecting branch lock & manager permissions) | **Ready** |

---

## 4. API-to-UI Contract Mapping

### 4.1 Platform Admin Mapping

| Frontend Page / Component | Backend Endpoint | Method | Query Params | Request DTO | Response DTO (Key Fields) | Permission & Scope | Pagination / Filtering | UI States |
|---|---|---|---|---|---|---|---|---|
| `/admin` — Visit & Directory Summary Cards | `/visits/stats/platform` + `/platform-admin/tenants?limit=1` + `/platform-admin/cafes?limit=1` + `/platform-admin/branches?limit=1` | `GET` | `limit=1` on list calls | None | `PlatformVisitStats` (`totalConfirmedVisits`, `uniqueCustomers`, `visitsByCafe[]`, `activityByPeriod`) + `meta.total` counts | `SUPER_ADMIN` (Platform-wide) | None (aggregate) | Loading skeleton cards; partial failure banner per widget; empty chart if 0 visits |
| `/admin/tenants` — Tenants Table | `/platform-admin/tenants` | `GET` | `page`, `limit`, `search`, `status`, `planCode` | None | `PaginatedResponse<PlatformTenantListItem>` (`owners[]`, `counts`, `subscriptionPlan`) | `PLATFORM_TENANTS_READ` (Platform) | Server-side pagination (`meta`), debounced search (300ms), status & plan dropdowns | Skeleton table rows; `ErrorBanner` with retry; `EmptyState` with "Clear filters" or "Create Tenant" |
| `/admin/tenants` — Create Tenant Modal | `/platform-admin/tenants` | `POST` | None | `PlatformCreateTenantDto` (`name`, `slug`, `planCode?`, `ownerIdentifier?`) | `PlatformTenantSummary` | `PLATFORM_TENANTS_MANAGE` (Platform) | N/A | Button loading spinner; inline `409` slug conflict & `404` owner not found errors |
| `/admin/tenants/[tenantId]` — Detail View | `/platform-admin/tenants/:tenantId` | `GET` | `cafesPage`, `cafesLimit`, `branchesPage`, `branchesLimit` | None | `PlatformTenantDetail` (`owners`, `cafes` + `cafesMeta`, `branches` + `branchesMeta`, `statistics`) | `PLATFORM_TENANTS_READ` (Platform) | Independent pagination for nested cafes & branches (max 50) | Full-page skeleton; `404` Not Found state with back link |
| `/admin/tenants/[tenantId]` — Edit / Status Modal | `/platform-admin/tenants/:tenantId`, `.../status` | `PATCH` | None | `PlatformUpdateTenantDto` / `UpdateTenantStatusDto` (`status`, `reason?`) | Updated tenant | `PLATFORM_TENANTS_MANAGE` (Platform) | N/A | Confirm dialog requiring reason on `SUSPENDED`/`CANCELLED`; optimistic refresh |
| `/admin/tenants/[tenantId]` — Activity Tab | `/platform-admin/tenants/:tenantId/activity` | `GET` | `page`, `limit` | None | `PaginatedResponse<AuditLogItem>` | `PLATFORM_TENANTS_READ` (Platform) | Server-side pagination | Skeleton rows; empty state if no activity |
| `/admin/cafes` — Cafes Table & Edit/Status | `/platform-admin/cafes`, `/:cafeId`, `/:cafeId/status` | `GET`, `PATCH` | `page`, `limit`, `search`, `tenantId`, `status` | `PlatformUpdateCafeDto` / `UpdateCafeStatusDto` | `PaginatedResponse<PlatformCafeListItem>` / `PlatformCafeDetail` | `PLATFORM_CAFES_READ` / `MANAGE` (Platform) | Server-side pagination, search, tenant & status filters | Skeleton; error banner; empty state; confirm dialog for suspend |
| `/admin/branches` — Branches Table & Detail/Status | `/platform-admin/branches`, `/:branchId`, `/:branchId/status` | `GET`, `PATCH` | `page`, `limit`, `search`, `tenantId`, `cafeId`, `status` | `UpdateBranchStatusDto` (`status`, `reason?`) | `PaginatedResponse<PlatformBranchListItem>` / `PlatformBranchDetail` | `PLATFORM_BRANCHES_READ` / `MANAGE` (Platform) | Server-side pagination, search, tenant/cafe/status filters | Skeleton; error banner; empty state; confirm dialog for deactivate |
| `/admin/audit-logs` — Audit Log Explorer | `/platform-admin/audit-logs` | `GET` | `page`, `limit`, `tenantId`, `actorId`, `action`, `entityType`, `status`, `from`, `to`, `timezone` | None | `PaginatedResponse<PlatformAuditLogItem>` | `PLATFORM_AUDIT_READ` (Platform) | Server-side pagination + multi-facet filter + date range (max 366 days) | Skeleton; `400` date range validation feedback; metadata JSON drawer |

### 4.2 Cafe Owner Dashboard Mapping

| Frontend Page / Component | Backend Endpoint | Method | Query Params | Request DTO | Response DTO (Key Fields) | Permission & Scope | Pagination / Filtering | UI States |
|---|---|---|---|---|---|---|---|---|
| `/dashboard` — Owner Overview | `/dashboard/overview` | `GET` | `cafeId?` | None | `OwnerOverviewResponse` (`scope`, `metrics`, `recentActivity`, `recentPurchases`) | `OWNER_DASHBOARD_READ` (Tenant + optional `cafeId`) | Cafe filter dropdown ("All Cafes" or specific cafe) | KPI card skeletons; `ErrorBanner`; empty state if `totalCafes === 0` with CTA to create cafe |
| `/dashboard/analytics` — Charts & Comparisons | `/dashboard/analytics` | `GET` | `period`, `from?`, `to?`, `timezone?`, `cafeId?`, `branchId?` | None | `OwnerAnalyticsResponse` (`scope`, `range`, `summary`, `purchaseTrends`, `customerGrowth`, `pointsTrends`, `rewardRedemptionTrends`, `branchPerformance`, `loyaltyProgramPerformance`) | `OWNER_ANALYTICS_READ` (Tenant + optional `cafeId`/`branchId`) | Period presets (`daily`/`weekly`/`monthly`/`custom`), custom date picker (max 366d), browser IANA timezone, cafe & branch filters | Chart skeletons; empty chart placeholder when trend array is empty; `400` inline banner for invalid range |
| `/dashboard/branches` — Branch Comparison Table | `/dashboard/branches` | `GET` | `page`, `limit`, `cafeId?`, `period?`, `from?`, `to?`, `timezone?` | None | `PaginatedResponse<OwnerBranchMetricsItem>` (`statistics`, `staffPerformance[]`) | `OWNER_BRANCHES_READ` (Tenant + optional `cafeId`) | Server-side pagination + cafe & optional date filter | Table skeleton; expandable staff performance row; empty state with "Add Branch" CTA |
| `/dashboard/branches/[branchId]` — Branch Detail | `/dashboard/branches/:branchId` | `GET` | `period?`, `from?`, `to?`, `timezone?`, `recentLimit` | None | `OwnerBranchDetailResponse` (`branch`, `range`, `statistics`, `cashierPerformance[]`, `recentPurchases[]`) | `OWNER_BRANCHES_READ` (Tenant + validated `branchId`) | Date range filter + `recentLimit` selector | Detail skeleton; `404` branch not found state |
| `/dashboard/activity` — Tenant Activity Log | `/dashboard/activity` | `GET` | `page`, `limit`, `action?`, `from?`, `to?`, `timezone?` | None | `PaginatedResponse<OwnerActivityItem>` | `OWNER_ACTIVITY_READ` (Tenant) | Server-side pagination + action filter + date range | Skeleton rows; empty state; metadata drawer |

### 4.3 Manager Dashboard Mapping

| Frontend Page / Component | Backend Endpoint | Method | Query Params | Request DTO | Response DTO (Key Fields) | Permission & Scope | Pagination / Filtering | UI States |
|---|---|---|---|---|---|---|---|---|
| `/manager` — Branch Dashboard | `/manager/dashboard` | `GET` | `branchId?`, `period?`, `from?`, `to?`, `timezone?` | None | `ManagerDashboardResponse` (`scope{isBranchLocked}`, `branch`, `statistics`, `loyaltyPerformance`, `cashierActivity[]`, `recentPurchases[]`) | `MANAGER_DASHBOARD_READ` (Locked to `staffBranchId` for branch manager; selectable for tenant-wide manager/owner) | Date range filter; branch switcher rendered **only** if `!scope.isBranchLocked` | KPI skeletons; locked-branch badge; `403` fallback if unauthorized branch in URL |
| `/manager/analytics` — Branch Analytics | `/manager/analytics` | `GET` | `branchId?`, `period?`, `from?`, `to?`, `timezone?` | None | `ManagerAnalyticsResponse` (`scope`, `range`, `summary`, `purchaseTrends`, `customerGrowth`, `pointsTrends`, `rewardRedemptionTrends`, `cashierActivity`, `rewardRedemptionStats`) | `MANAGER_ANALYTICS_READ` (Branch-locked or selectable) | Period presets + custom date range + timezone | Chart skeletons; empty state per chart; cashier & reward tables |
| `/manager/activity` — Branch Activity Feed | `/manager/activity` | `GET` | `page`, `limit`, `branchId?`, `from?`, `to?`, `timezone?` | None | `PaginatedResponse<ManagerActivityItem>` | `MANAGER_ACTIVITY_READ` (Branch-locked or selectable) | Server-side pagination + date range | Skeleton rows; empty state |
| `/manager/activity` — Visits & Redemptions Tabs | `/visits/cafe/:cafeId` & `/rewards/redemptions/cafe/:cafeId` | `GET` | `page`, `limit`, `branchId?`, `status?` | None | Paginated visits / redemptions | `OWNER`/`MANAGER`/`CASHIER` (Backend enforces branch scope) | Server-side pagination | Tabbed lazy fetch; skeleton; empty state |

---

## 5. Security Assessment

### 5.1 Verified Controls (Already Strong)

1. **HttpOnly Cookie Session Lifecycle:** `cl_access` (15m, `HttpOnly`, `SameSite=Lax`, `path=/`) and `cl_refresh` (7d, `HttpOnly`, `SameSite=Lax`, `path=/api/v1/auth`) prevent XSS token exfiltration. `clearStoredSession()` actively purges legacy `cl_access_token` / `cl_refresh_token` keys.
2. **CSRF Protection:** `CsrfGuard` validates `cl_csrf` cookie against `X-CSRF-Token` header using `timingSafeEqual` on all mutating methods, including `/auth/refresh` and `/auth/logout`. `apps/web/src/services/api.ts` reads the live `cl_csrf` cookie before every mutating request so cross-tab rotations stay in sync.
3. **Cross-Tab Refresh Coordination:** `api.ts` uses the Web Locks API (`navigator.locks.request('cl_auth_refresh_lock', ...)`) and handles `409 Conflict` from concurrent refresh token rotation cleanly.
4. **Authoritative Backend Authorization:** Every Phase 5 endpoint enforces `JwtAuthGuard`, `TenantIsolationGuard` (where tenant-scoped), `RolesGuard`, `PermissionsGuard`, and `AuthorizationPolicyService` (`resolveOwnerScope` / `resolveManagerScope`). Client-supplied `X-Tenant-Id`, `cafeId`, and `branchId` are always verified against DB ownership and `staffBranchId`.
5. **No Secrets in Frontend Bundles:** Only `NEXT_PUBLIC_API_URL` (and optional dev-only `NEXT_PUBLIC_SHOW_DEMO_CREDENTIALS`) are referenced in `apps/web`.

### 5.2 Security Findings & Required Frontend Hardening

| ID | Severity | Finding (Verified in Code) | Required Phase 6 Remediation |
|---|---|---|---|
| **SEC-01** | **High** | `apps/web/next.config.ts:29` sets `script-src 'self' 'unsafe-inline' 'unsafe-eval'` unconditionally, weakening CSP in production. | Restrict `'unsafe-eval'` to `process.env.NODE_ENV === 'development'` only. |
| **SEC-02** | **High** | `apps/web/src/app/dashboard/layout.tsx` performs no role/permission checks; any authenticated user (including `USER` customers or `CASHIER`s) can navigate to any route and trigger unauthorized API calls. | Implement a centralized `RouteGuard` + role-specific layouts (`/admin/layout.tsx`, `/dashboard/layout.tsx`, `/manager/layout.tsx`) checking `platformRole`, active `tenantRole`, and derived permissions. Backend remains authoritative. |
| **SEC-03** | **Medium** | `apps/web/src/services/api.ts:146` calls `clearStoredSession()` when refresh fails, but `AuthProvider` is not notified — leaving stale `user` state rendered until manual reload. | Emit a session-expired callback/event from `api.ts` subscribed by `AuthProvider` to immediately clear state and redirect to `/login?reason=expired`. |
| **SEC-04** | **Medium** | `AuthProvider.login` (`auth-provider.tsx:135`) does not call `clearStoredSession()` prior to logging in, risking stale `cl_active_tenant_id`/`cl_active_cafe_id` when switching accounts without clicking Sign Out. | Call `clearStoredSession()` before `login()` and `register()`, and filter `tenantMemberships` to `status === 'ACTIVE'` and `tenant.status IN ('ACTIVE', 'TRIAL')`. |
| **SEC-05** | **Medium** | Branch-assigned `MANAGER` (`activeTenant.branchId !== null`) could be presented with branch/cafe selectors in shared UI components, inviting confusing `403` errors. | Derive `isBranchLocked` from `activeTenant.role === 'MANAGER' && Boolean(activeTenant.branchId)` (and confirm via API `scope.isBranchLocked`). Hide branch selectors and never pass another `branchId` for locked managers. |
| **SEC-06** | **Low** | `apps/web/src/app/register/page.tsx:40` hardcodes `planCode: 'growth'` on self-signup, and `apps/api/src/main.ts:105` accepts only a single `CORS_ORIGIN` string. | Document deployment requirement that `CORS_ORIGIN` must exactly match the deployed web origin (HTTPS in production so `secure: true` cookies transmit). Review `planCode` default with product team. |
| **SEC-07** | **Low** | Error/logging hygiene: Ensure no frontend error boundary, toast, or console log prints `X-CSRF-Token`, customer QR codes (`cu_*`), or raw `ApiError.details` in production. | Centralize error display via `formatApiError`; strip raw stack/payload logging in production builds. |

---

## 6. Proposed Frontend Architecture

Use existing Next.js 15 App Router + React 19 + Tailwind CSS v4 + Recharts + Lucide stack. **Do not add heavy state/UI libraries** unless justified (e.g., avoid Redux/MUI; keep bundle lean).

### 6.1 Route Organization & Layouts per Role

```text
apps/web/src/app/
├── page.tsx                         # Public landing page
├── login/page.tsx                   # Role-aware post-login redirect
├── register/page.tsx                # Cafe onboarding
├── unauthorized/page.tsx            # Friendly 403 / customer-account screen
├── admin/                           # Platform Admin Console (SUPER_ADMIN only)
│   ├── layout.tsx                   # AdminGuard + AdminShell (no X-Tenant-Id)
│   ├── page.tsx                     # Platform Overview
│   ├── tenants/page.tsx             # Tenant directory + create modal
│   ├── tenants/[tenantId]/page.tsx  # Tenant detail + cafes/branches/activity
│   ├── cafes/page.tsx               # Platform cafes directory
│   ├── cafes/[cafeId]/page.tsx      # Cafe detail
│   ├── branches/page.tsx            # Platform branches directory
│   ├── branches/[branchId]/page.tsx # Branch detail
│   └── audit-logs/page.tsx          # Platform audit log explorer
├── dashboard/                       # Cafe Owner Console (OWNER; operational pages shared by role)
│   ├── layout.tsx                   # Owner/Staff Guard + OwnerShell
│   ├── page.tsx                     # Owner Overview (/dashboard/overview)
│   ├── analytics/page.tsx           # Owner Analytics (/dashboard/analytics)
│   ├── branches/page.tsx            # Branch comparison (/dashboard/branches) + CRUD/Staff
│   ├── branches/[branchId]/page.tsx # Branch detail (/dashboard/branches/:branchId)
│   ├── activity/page.tsx            # Tenant audit activity (/dashboard/activity)
│   ├── customers/page.tsx           # Operational: Customers
│   ├── purchases/page.tsx           # Operational: Purchases & POS
│   ├── loyalty/page.tsx             # Operational: Loyalty & Rewards
│   └── qr/page.tsx                  # Operational: Branch QR
└── manager/                         # Manager Console (MANAGER & OWNER)
    ├── layout.tsx                   # ManagerGuard + ManagerShell (branch-locked aware)
    ├── page.tsx                     # Manager Dashboard (/manager/dashboard)
    ├── analytics/page.tsx           # Manager Analytics (/manager/analytics)
    └── activity/page.tsx            # Branch Activity (/manager/activity + visits/redemptions tabs)
```

### 6.2 Typed API Client & Domain Service Modules

Keep `apps/web/src/services/api.ts` as the single low-level transport (cookies, CSRF, Web Locks refresh, `AbortSignal`, `X-Tenant-Id`, session-expiry event). Add domain-specific typed modules:

- `apps/web/src/types/api.ts` (core shared + operational types)
- `apps/web/src/types/platform-admin.ts` (exact Phase 5 `/platform-admin/*` + `/visits/stats/platform` DTOs & responses)
- `apps/web/src/types/dashboard.ts` (exact Phase 5 `/dashboard/*` & `/manager/*` DTOs & responses)
- `apps/web/src/services/platform-admin.api.ts` (explicitly passes `tenantId: null` so `X-Tenant-Id` is never leaked to platform-admin endpoints)
- `apps/web/src/services/owner-dashboard.api.ts`
- `apps/web/src/services/manager-dashboard.api.ts`

### 6.3 Authentication, Permissions & Navigation

- **Permission Helper (`apps/web/src/lib/permissions.ts`):** Mirror `Permission` enum and `resolveRolePermissions(platformRole, tenantRole)` from `apps/api/src/common/authorization/permissions.ts` for UI gating only (never as a security substitute).
- **Navigation Config (`apps/web/src/config/navigation.ts`):** Declarative nav arrays per shell (`ADMIN_NAV`, `OWNER_NAV`, `MANAGER_NAV`, `CASHIER_NAV`), filtered by `hasPermission(...)` and `isBranchLocked`.
- **Context Selectors:**
  - Platform Admin Shell: No tenant/cafe switcher (uses explicit filter dropdowns inside pages).
  - Owner Shell: Tenant switcher (if multiple active tenants) + optional Cafe filter ("All Cafes" vs specific cafe).
  - Manager Shell: Static branch badge when `isBranchLocked === true`; branch selector only when `isBranchLocked === false`.

### 6.4 Data Fetching, Caching, Forms & Charts

- **Data Fetching Hook (`apps/web/src/hooks/use-api-query.ts`):** Lightweight custom hook encapsulating `AbortController`, request sequence numbers (preventing stale race conditions on rapid filter/tenant switches), `loading`, `error`, `data`, `refetch`, and optional short-TTL in-memory cache keyed by `[endpoint, tenantId, serializedParams]` (invalidated on mutations and tenant/logout changes). Avoids adding `@tanstack/react-query` unless team prefers it.
- **URL-Synced Filters:** Keep `page`, `limit`, `search`, `status`, `period`, `from`, `to`, `cafeId`, `branchId` in URL `searchParams` so views are bookmarkable and back-button safe.
- **Form Validation:** Reusable client-side validators matching backend `class-validator` rules (e.g., slug `/^[a-z0-9-]+$/`, `minLength`/`maxLength`, decimal money strings, date range `from <= to` and `<= 366` days) with bilingual error messages, while always surfacing server `400` messages cleanly.
- **Charting Strategy:** Continue using installed **Recharts `^2.15.1`** (`ResponsiveContainer`, `AreaChart`/`LineChart` for revenue & customer growth, `BarChart` for points earned vs redeemed & branch comparison). Format monetary strings via `Intl.NumberFormat(locale)` (never floating-point arithmetic on money strings in UI) and handle RTL axis/tooltip alignment cleanly.
- **Reusable Tables & Filters (`apps/web/src/components/ui/`):**
  - `DataTable<T>`: Responsive desktop table + mobile card fallback, loading skeleton rows, empty state slot, row click handler.
  - `PaginationControls`: Page indicator (`meta.page / meta.totalPages`), total count (`meta.total`), prev/next buttons, RTL-aware chevrons.
  - `DateRangeFilter`: Presets (`daily` 30d / `weekly` 12w / `monthly` 12m / `custom`), `<input type="date">` `from`/`to`, auto-detected browser timezone (`Intl.DateTimeFormat().resolvedOptions().timeZone` with `'UTC'` fallback).
- **RTL/LTR & Responsive Design:** Continue using Tailwind CSS v4 logical properties (`ps-*`, `pe-*`, `ms-*`, `me-*`, `border-e`, `text-start`, `text-end`, `start-*`, `end-*`) so every new table, filter bar, drawer, and chart works identically in Arabic (`rtl`) and English (`ltr`) across mobile, tablet, and desktop (`max-w-[1440px]`).

---

## 7. Missing API Requirements

Per mandatory constraints, **no fake APIs or mock data will be created**. The following backend gaps were identified by inspecting `apps/api/src/modules/`:

| Gap ID | Severity | Missing Capability | Proposed Backend Endpoint(s) | Impact on Phase 6 |
|---|---|---|---|---|
| **GAP-01** | **High (Blocker for full Admin Overview)** | Platform-wide KPI summary (total/active/suspended tenants, cafes, branches; total users; total customer memberships; platform-wide completed purchases, revenue, refunds, points issued/redeemed, redemptions) | `GET /api/v1/platform-admin/overview` (`PLATFORM_TENANTS_READ` or new `PLATFORM_OVERVIEW_READ`) | `/admin` can currently show only visit stats (`/visits/stats/platform`) and total counts via `limit=1` list calls. Financial, user, and status-breakdown KPIs cannot be shown without this endpoint. |
| **GAP-02** | **High (Blocker for Admin User Management)** | List, search, filter, view, and suspend/activate platform `User` accounts | `GET /api/v1/platform-admin/users`, `GET /api/v1/platform-admin/users/:userId`, `PATCH /api/v1/platform-admin/users/:userId/status` | Required by Phase 6 Platform Admin spec ("User and membership management"). Cannot be implemented until backend adds these audited endpoints. |
| **GAP-03** | **High (Blocker for Admin Membership Management)** | Cross-tenant customer `Membership` search/list and status moderation | `GET /api/v1/platform-admin/memberships`, `PATCH /api/v1/platform-admin/memberships/:membershipId/status` | Currently memberships are only listable per cafe via `GET /memberships/cafe/:cafeId` (requiring `X-Tenant-Id` + `cafeId`). |
| **GAP-04** | **Medium** | Dynamic list of available `SubscriptionPlan` codes (`starter`, `growth`, `pro`) and limits | `GET /api/v1/platform-admin/plans` | Create/Edit Tenant forms can temporarily use known seeded codes (`starter`, `growth`, `pro`), but dynamic plans prevent drift. |
| **GAP-05** | **Low** | Owner Overview visit KPIs (`confirmedVisits`, `initiatedVisits`) | Optional addition to `GET /api/v1/dashboard/overview` | Non-blocking: visits are already available in `/dashboard/branches`, `/dashboard/analytics`, and `/visits/stats/cafe/:cafeId`. |
| **GAP-06** | **Low** | Unified Manager Activity stream including visits & redemptions alongside purchases | Optional enhancement to `GET /api/v1/manager/activity` | Non-blocking: `/manager/activity` UI can display Purchases/Refunds as the primary feed with dedicated tabs for Visits (`/visits/cafe/:cafeId`) and Redemptions (`/rewards/redemptions/cafe/:cafeId`). |

---

## 8. Phased Implementation Roadmap

Each phase is independently testable and shippable without modifying backend code (Phases 6.1–6.5). Phase 6.6 is explicitly gated on a Phase 5.2 backend release addressing GAP-01–GAP-04.

### Phase 6.1 — Foundation, Auth Hardening, Permissions & Shared UI Kit
- **Backend Dependencies:** Existing `/auth/*`, `/tenants`, `/cafes`.
- **Files to Create/Modify:**
  - Modify: `apps/web/next.config.ts` (SEC-01 CSP fix), `apps/web/src/services/api.ts` (SEC-03 session-expired callback), `apps/web/src/providers/auth-provider.tsx` (SEC-04 active membership filtering, login state reset, role/scope helpers), `apps/web/src/app/login/page.tsx` (role-based post-login redirect).
  - Create: `apps/web/src/lib/permissions.ts`, `apps/web/src/hooks/use-api-query.ts`, `apps/web/src/types/platform-admin.ts`, `apps/web/src/types/dashboard.ts`, `apps/web/src/components/auth/role-guard.tsx`, `apps/web/src/app/unauthorized/page.tsx`, `apps/web/src/components/ui/data-table.tsx`, `apps/web/src/components/ui/pagination.tsx`, `apps/web/src/components/ui/date-range-filter.tsx`, `apps/web/src/components/ui/filter-bar.tsx`.
- **Security Considerations:** Enforce SEC-01 through SEC-05; ensure `platform-admin` client never sends `X-Tenant-Id`.
- **Tests:** Set up Vitest + React Testing Library in `apps/web`; unit tests for `permissions.ts`, `api.ts` (CSRF/401/409 refresh & expiry event), `RoleGuard`, `DateRangeFilter` validation.
- **Acceptance Criteria:** `SUPER_ADMIN` redirects to `/admin`, `OWNER` to `/dashboard`, `MANAGER` to `/manager`, `CASHIER` to `/dashboard/purchases`, plain `USER` to `/unauthorized`; `web:typecheck`, `web:build`, and unit tests pass.

### Phase 6.2 — Cafe Owner Dashboard Integration (`/dashboard/*`)
- **Backend Dependencies:** Existing `GET /dashboard/overview`, `/dashboard/analytics`, `/dashboard/branches`, `/dashboard/branches/:branchId`, `/dashboard/activity`.
- **Files to Create/Modify:**
  - Create: `apps/web/src/services/owner-dashboard.api.ts`, `apps/web/src/components/charts/analytics-charts.tsx`, `apps/web/src/app/dashboard/analytics/page.tsx`, `apps/web/src/app/dashboard/branches/[branchId]/page.tsx`, `apps/web/src/app/dashboard/activity/page.tsx`.
  - Modify: `apps/web/src/app/dashboard/layout.tsx`, `apps/web/src/components/layout/app-shell.tsx` (permission-aware nav), `apps/web/src/app/dashboard/page.tsx` (replace legacy aggregation with `/dashboard/overview`), `apps/web/src/app/dashboard/branches/page.tsx` (integrate `/dashboard/branches` performance metrics alongside branch/staff CRUD).
- **Security Considerations:** Only `OWNER` (and `SUPER_ADMIN` with tenant context) can render `/dashboard`, `/dashboard/analytics`, `/dashboard/activity`; `MANAGER` and `CASHIER` are redirected away before firing 403-bound requests.
- **Tests:** Component & integration tests mocking API responses for overview, analytics charts, date-range changes, branch comparison, and empty/error states.
- **Acceptance Criteria:** All 5 Owner Phase 5 endpoints integrated with zero mock data; RTL/LTR and dark mode verified; `403`/`404` states handled gracefully.

### Phase 6.3 — Manager Dashboard Integration (`/manager/*`)
- **Backend Dependencies:** Existing `GET /manager/dashboard`, `/manager/analytics`, `/manager/activity`, `/visits/cafe/:cafeId`, `/rewards/redemptions/cafe/:cafeId`.
- **Files to Create/Modify:**
  - Create: `apps/web/src/services/manager-dashboard.api.ts`, `apps/web/src/app/manager/layout.tsx`, `apps/web/src/components/layout/manager-shell.tsx`, `apps/web/src/app/manager/page.tsx`, `apps/web/src/app/manager/analytics/page.tsx`, `apps/web/src/app/manager/activity/page.tsx`.
- **Security Considerations:** Branch-locked manager (`activeTenant.branchId !== null` / `scope.isBranchLocked === true`) cannot see or select other branches, cannot access Owner-only routes, and receives clean `403` handling if a foreign `branchId` is manually typed in the URL.
- **Tests:** Tests verifying branch-locked vs tenant-wide manager UI behavior, cashier denial, and branch-scoped activity pagination.
- **Acceptance Criteria:** Branch manager sees only assigned branch metrics, cashier activity, and activity feed; tenant-wide manager can switch authorized branches; `CASHIER` is denied access to `/manager/*`.

### Phase 6.4 — Platform Admin Console (Existing APIs — `/admin/*`)
- **Backend Dependencies:** Existing `/platform-admin/tenants*`, `/platform-admin/cafes*`, `/platform-admin/branches*`, `/platform-admin/audit-logs`, `/visits/stats/platform`.
- **Files to Create/Modify:**
  - Create: `apps/web/src/services/platform-admin.api.ts`, `apps/web/src/app/admin/layout.tsx`, `apps/web/src/components/layout/admin-shell.tsx`, `apps/web/src/app/admin/page.tsx`, `apps/web/src/app/admin/tenants/page.tsx`, `apps/web/src/app/admin/tenants/[tenantId]/page.tsx`, `apps/web/src/app/admin/cafes/page.tsx`, `apps/web/src/app/admin/cafes/[cafeId]/page.tsx`, `apps/web/src/app/admin/branches/page.tsx`, `apps/web/src/app/admin/branches/[branchId]/page.tsx`, `apps/web/src/app/admin/audit-logs/page.tsx`.
- **Security Considerations:** Strict `SUPER_ADMIN` guard; non-admin users redirected to `/unauthorized`; status mutations (`SUSPENDED`/`INACTIVE`) require confirmation dialog with optional audit reason; `X-Tenant-Id` is omitted on all `/platform-admin/*` calls.
- **Tests:** Unit/integration tests for tenant creation/status workflows, nested pagination on tenant detail, cross-tenant cafe/branch filters, and audit log filtering.
- **Acceptance Criteria:** All 14 `/platform-admin/*` endpoints + `/visits/stats/platform` integrated; zero fake KPIs displayed on `/admin` (explicitly scoped to verified counts + visit stats until GAP-01 lands).

### Phase 6.5 — Operational Pages Polish, Accessibility & End-to-End Verification
- **Backend Dependencies:** All existing operational + Phase 5 endpoints.
- **Files to Modify:** Existing `/dashboard/customers`, `/dashboard/purchases`, `/dashboard/loyalty`, `/dashboard/qr` (adopt shared `DataTable`, `PaginationControls`, centralized `permissions.ts`, and `useApiQuery`).
- **Tests:** Playwright E2E suite against live local `apps/api` + PostgreSQL verifying all roles (`SUPER_ADMIN`, `OWNER`, tenant-wide `MANAGER`, branch-locked `MANAGER`, `CASHIER`, `USER`), CSRF + cookie refresh, RTL/LTR toggle, and cross-tenant/cross-branch isolation.
- **Acceptance Criteria:** Full Playwright E2E matrix green; `npm run web:typecheck`, `npm run web:build`, `npm run api:test`, and `npm run api:test:e2e` all pass.

### Phase 6.6 — Blocked Platform Admin Completions (Gated on Backend Phase 5.2)
- **Backend Dependencies:** **Blocked** on GAP-01 (`/platform-admin/overview`), GAP-02 (`/platform-admin/users*`), GAP-03 (`/platform-admin/memberships*`), GAP-04 (`/platform-admin/plans`).
- **Scope:** Upgrade `/admin` overview with full platform financial/user KPIs; add `/admin/users` (user directory + status moderation + cross-tenant membership lookup); replace static plan selector with `/platform-admin/plans`.

---

## 9. Testing & Acceptance Strategy

1. **Static & Build Gates:**
   - `npm run web:typecheck` (`tsc --noEmit`) — zero errors.
   - `npm run web:build` (`next build`) — clean production build with strict CSP.
   - `npm --prefix apps/web run lint` — zero lint errors.
2. **Frontend Unit & Component Tests (Vitest + React Testing Library — new in Phase 6.1):**
   - Permission matrix parity tests against backend `resolveRolePermissions`.
   - `apiRequest` tests: CSRF header injection, `credentials: 'include'`, `401 -> refresh -> retry`, `409` concurrent refresh recovery, session-expiry callback.
   - Component tests for `RoleGuard`, `DateRangeFilter`, `DataTable`, `PaginationControls`, and key dashboard pages (loading, success, empty, `403`, `404`, `500` states).
3. **Full-Stack E2E Tests (Playwright against real `apps/api` + seeded DB — Phase 6.5):**
   - Role login & redirect matrix (`SUPER_ADMIN`, `OWNER`, tenant-wide `MANAGER`, branch `MANAGER`, `CASHIER`, `USER`).
   - Tenant/cafe/branch isolation checks (branch manager cannot switch branches or view Owner routes; Owner cannot access `/admin`).
   - Platform Admin suspend/activate tenant/cafe/branch + audit log verification.
   - Owner analytics date-range switching & branch comparison verification.
   - Arabic RTL & English LTR visual/layout smoke checks.
4. **Backend Regression Guarantee:**
   - Re-run `npm run api:test` and `npm run api:test:e2e` at completion of Phase 6 to prove zero backend regressions.

---

## 10. Risks & Unresolved Decisions

| # | Risk / Decision | Impact | Recommendation / Owner Action |
|---|---|---|---|
| **1** | **Backend Phase 5.2 timing for GAP-01–GAP-04** | Platform Admin `/admin` lacks financial/user KPIs and `/admin/users` cannot be built without backend endpoints. | Approve starting Phases 6.1–6.5 immediately while scheduling a scoped Phase 5.2 backend PR for GAP-01–GAP-04. |
| **2** | **Cross-origin cookie behavior in production** | `cl_access` / `cl_refresh` use `SameSite=Lax`. If `apps/web` and `apps/api` are deployed on different registrable domains (e.g., `app.domainA.com` vs `api.domainB.com`), browsers will block `SameSite=Lax` cookies on cross-site `fetch`. | Deploy under the same parent site (e.g., `app.example.com` + `api.example.com`) or behind a reverse proxy (`/api/v1`), and verify `CORS_ORIGIN` matches exactly. |
| **3** | **Currency display across multi-currency tenants** | Aggregate `totalRevenue` fields in `/dashboard/*` and `/platform-admin/*` return formatted decimal strings (`"150.00"`) without a currency code field on the aggregate object (individual purchases include `currency`, defaulting to `EGP`). | Confirm whether v1 assumes a single currency per cafe/tenant (`EGP` default from `loyaltyRule.currency` / purchase `currency`) or if backend should return `currency` on overview/analytics summaries. |
| **4** | **Cashier web console scope** | `CASHIER` is denied `/dashboard/*` (Owner analytics) and `/manager/*` by Phase 5 permissions, but retains access to `/dashboard/purchases`, `/dashboard/customers`, `/dashboard/loyalty` (redeem), `/dashboard/qr` (view). | Confirm whether `CASHIER` should land on `/dashboard/purchases` with a minimal POS-only sidebar. |
| **5** | **Self-registration `planCode: 'growth'` in `apps/web/src/app/register/page.tsx`** | New self-registered cafes currently receive the `growth` plan instead of `starter`. | Confirm intended default plan for self-service registration. |
