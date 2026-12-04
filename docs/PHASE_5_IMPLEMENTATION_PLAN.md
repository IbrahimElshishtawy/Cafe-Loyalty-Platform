# Cafe Loyalty Platform — Phase 5 Implementation Plan

## 1. Existing Architecture Findings

Inspection of the monorepo (`apps/api`, `apps/web`, `docs/SPECIFICATION.md`, `PHASE_4_8_REMEDIATION_REPORT.md`, and `apps/api/prisma/schema.prisma`) establishes the following verified baseline:

- **Backend Stack:** NestJS 11 (`@nestjs/common`, `@nestjs/swagger`, `@nestjs/throttler`), Prisma 6.19.3 on PostgreSQL 16 (`localhost:5433`, 5 applied migrations up to `20261203214500_phase4_8_accounting_families_ratelimit`), `class-validator` + `class-transformer` with global `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })`, global API prefix `/api/v1`.
- **Frontend Stack:** Next.js 15.5.29 (`apps/web`) with cookie-based auth, CSRF header propagation (`X-CSRF-Token`), Web Locks cross-tab refresh coordination, and security headers. Existing dashboard overview page (`apps/web/src/app/dashboard/page.tsx`) currently fans out to `/visits/stats/cafe/:cafeId`, `/memberships/cafe/:cafeId`, `/purchases/cafe/:cafeId`, and `/rewards/cafe/:cafeId`. No unrelated frontend redesign is required in Phase 5.
- **Uncommitted Phase 4.8 Changes in Working Tree:** `git status` shows verified Phase 4.8 files (`PHASE_4_8_REMEDIATION_REPORT.md`, `apps/api/src/modules/auth/auth.service.ts`, `apps/api/src/modules/qr/qr.service.ts`, and E2E setup/verification suites). All Phase 4.8 changes will be preserved untouched.
- **Role Architecture (from `schema.prisma`):**
  - `PlatformRole`: `USER`, `SUPER_ADMIN`
  - `TenantRole`: `OWNER`, `MANAGER`, `CASHIER`
  - `TenantMember.branchId`: nullable UUID.
    - `OWNER`: `branchId = null` (tenant-wide authority).
    - `MANAGER`: either **tenant-wide** (`branchId = null`) or **branch-assigned** (`branchId != null`).
    - `CASHIER`: strictly **branch-assigned** (`branchId != null`).
  - **Customer**: `PlatformRole.USER` without `TenantMember` staff access, interacting via `Membership`.
- **Loyalty & Financial Accounting Invariants (Phase 4.8):**
  - `LoyaltyPointBucket` disposition conservation `CHECK` constraint (`initial_points = remaining + redeemed + expired + refunded + offset + absorbed_deficit`).
  - Immutable `LoyaltyPointAllocation` ledger (`points > 0`).
  - `LoyaltyAccount.outstandingDeficit >= 0`.
  - Exact integer minor-unit BigInt arithmetic (`money.util.ts`) and PostgreSQL `DECIMAL` storage.
  - Refresh token families, CSRF guard, PostgreSQL-backed distributed rate limiting (`rate_limit_entries`), versioned QR encryption keys, and `runWithTxRetry`.

## 2. Existing Features Reusable in Phase 5

- `PrismaService` & `DatabaseModule` (`apps/api/src/database/`)
- `JwtAuthGuard`, `CsrfGuard`, `ThrottlerGuard` (global guards in `AppModule`)
- `TenantIsolationGuard` (`apps/api/src/common/guards/tenant-isolation.guard.ts`) — validates `x-tenant-id`, blocks `SUSPENDED`/`CANCELLED` tenants, attaches `req.tenantId`, `req.tenantRole`, `req.staffBranchId`.
- `RolesGuard` (`apps/api/src/common/guards/roles.guard.ts`) + `@PlatformRoles()` / `@TenantRoles()` decorators.
- `StaffAuthorizationService` (`apps/api/src/common/services/staff-authorization.service.ts`) — branch/cafe access verification, tenant-wide management checks, and `runWithTxRetry`.
- `PaginationQueryDto` & `buildPaginatedResult` (`apps/api/src/common/dto/pagination.dto.ts`).
- `AuditModule` & `AuditService` (`apps/api/src/modules/audit/`) — existing global module writing to `audit_logs`.
- Existing domain modules (`TenantsModule`, `CafesModule`, `BranchesModule`, `VisitsModule`, `PurchasesModule`, `LoyaltyModule`, `RewardsModule`, `MembershipsModule`, `QrModule`) — all preserved without breaking changes.

## 3. Missing Capabilities to Implement

1. **Centralized Authorization Policy & Permissions Model:**
   - Dedicated `Permission` enum, role-to-permission matrix, `@RequirePermissions(...)` decorator, `PermissionsGuard`, and `AuthorizationPolicyService` for consistent server-side tenant/cafe/branch scope resolution.
2. **Enhanced Audit Logging:**
   - Extend `AuditLog` with `actorRole` and `status` (`SUCCESS` | `FAILURE`).
   - Add metadata sanitization to guarantee secrets/tokens/passwords are never persisted.
   - Add transactional audit helper (`logInTx`) so administrative mutations and their audit entries commit atomically.
   - Add read-only query APIs for Platform Admin (`/api/v1/platform-admin/audit-logs`) and tenant-scoped activity.
3. **Platform Admin Module (`/api/v1/platform-admin/*`):**
   - Tenant management: list/search/filter/paginate, create, view details (owners, plan, cafes, branches, operational counts), update metadata, activate/suspend/cancel with audit trail, view tenant-level activity.
   - Cafe management: cross-tenant list/search/filter/paginate, view details (tenant, branches, loyalty programs, stats), update permitted metadata, activate/suspend with audit trail.
   - Branch management: cross-tenant list/filter/paginate, view details (tenant, cafe, assigned managers & cashiers, operational stats), activate/deactivate with audit trail (never allowing tenant/cafe reassignment).
   - Audit logs: paginated, filtered platform-wide audit log viewer.
4. **Cafe Owner Dashboard Module (`/api/v1/dashboard/*`):**
   - Overview dashboard (DB-aggregated counts, authoritative ledger points issued/redeemed, purchases/refunds, revenue, bounded recent activity).
   - Analytics (daily/weekly/monthly/custom date ranges, validated IANA timezone with half-open `[startUtc, endUtc)` boundaries, purchase trends, customer growth, points earned/redeemed trends, reward redemption trends, branch performance comparison, loyalty program performance).
   - Branch dashboard (list authorized branches with performance metrics & cashier/manager breakdown, single branch detail view).
   - Tenant-scoped activity feed (paginated, filterable).
5. **Cafe Manager Dashboard Module (`/api/v1/manager/*`):**
   - Strictly scoped to assigned branch for branch-assigned managers (`req.staffBranchId`), or tenant-wide for unassigned managers/owners.
   - Branch overview, statistics, recent purchases, customer activity, loyalty performance, cashier activity, reward redemption statistics, analytics, and activity feed.

## 4. Required Schema Changes (Incremental & Backward-Compatible)

Migration: `phase5_audit_fields_and_dashboard_indexes`

- `audit_logs`:
  - Add `actor_role VARCHAR(64) NULL` (`actorRole String?`)
  - Add `status VARCHAR(32) NOT NULL DEFAULT 'SUCCESS'` (`status String @default("SUCCESS")`)
  - Add indexes: `(action, created_at)`, `(status, created_at)`, `(created_at)`.
- Dashboard & analytics composite indexes:
  - `purchases`: `(tenant_id, branch_id, created_at)`, `(tenant_id, status, created_at)`
  - `memberships`: `(tenant_id, cafe_id, joined_at)`, `(tenant_id, branch_id, joined_at)`
  - `reward_redemptions`: `(tenant_id, branch_id, redeemed_at)`
  - `loyalty_transactions`: `(tenant_id, transaction_type, created_at)`
  - `branches`: `(tenant_id, status)`

Zero destructive changes. Zero mutations to Phase 4.8 accounting tables or `CHECK` constraints.

## 5. Suspended Tenant & Suspended Cafe Policy

- **Suspended Tenant (`TenantStatus.SUSPENDED`):**
  - Blocked from all tenant-scoped operational and dashboard endpoints (`TenantIsolationGuard` returns `403 Forbidden`).
  - Blocked from customer join, QR scan/visit start, purchase creation/refund, and reward redemption.
  - All financial, loyalty ledger, bucket, allocation, and customer records are preserved intact and never deleted or mutated.
  - Platform Admin (`SUPER_ADMIN`) retains read, metadata update, audit inspection, and reactivation capabilities via `/api/v1/platform-admin/tenants/*`.
- **Suspended Cafe (`CafeStatus.SUSPENDED`):**
  - Blocked from active staff mutations (creating branches, rewards, loyalty edits, purchases, visits, redemptions).
  - Historical data remains intact and visible in Platform Admin and Owner dashboards.
  - Platform Admin can reactivate via `/api/v1/platform-admin/cafes/:cafeId/status`.

## 6. API Endpoint Design

### Platform Admin (`/api/v1/platform-admin`)
- `GET /api/v1/platform-admin/tenants`
- `POST /api/v1/platform-admin/tenants`
- `GET /api/v1/platform-admin/tenants/:tenantId`
- `PATCH /api/v1/platform-admin/tenants/:tenantId`
- `PATCH /api/v1/platform-admin/tenants/:tenantId/status`
- `GET /api/v1/platform-admin/tenants/:tenantId/activity`
- `GET /api/v1/platform-admin/cafes`
- `GET /api/v1/platform-admin/cafes/:cafeId`
- `PATCH /api/v1/platform-admin/cafes/:cafeId`
- `PATCH /api/v1/platform-admin/cafes/:cafeId/status`
- `GET /api/v1/platform-admin/branches`
- `GET /api/v1/platform-admin/branches/:branchId`
- `PATCH /api/v1/platform-admin/branches/:branchId/status`
- `GET /api/v1/platform-admin/audit-logs`

### Cafe Owner Dashboard (`/api/v1/dashboard`)
- `GET /api/v1/dashboard/overview`
- `GET /api/v1/dashboard/analytics`
- `GET /api/v1/dashboard/branches`
- `GET /api/v1/dashboard/branches/:branchId`
- `GET /api/v1/dashboard/activity`

### Cafe Manager Dashboard (`/api/v1/manager`)
- `GET /api/v1/manager/dashboard`
- `GET /api/v1/manager/analytics`
- `GET /api/v1/manager/activity`

## 7. Permission Matrix

Detailed in `docs/PHASE_5_PERMISSION_MATRIX.md`.

## 8. Security Considerations

- Default-deny authorization via `JwtAuthGuard` + `RolesGuard` + `PermissionsGuard` + `TenantIsolationGuard`.
- Platform Admin routes explicitly require `PlatformRole.SUPER_ADMIN` and reject all `PlatformRole.USER` accounts regardless of tenant role.
- Owner Dashboard routes explicitly require `TenantRole.OWNER` (or `SUPER_ADMIN` with `X-Tenant-Id`), rejecting `MANAGER` and `CASHIER`.
- Manager Dashboard routes require `TenantRole.MANAGER` or `OWNER` (or `SUPER_ADMIN`), rejecting `CASHIER`, and enforce `staffBranchId` lock for branch-assigned managers.
- Client-supplied `tenantId`, `cafeId`, `branchId` are always validated against DB ownership and caller scope.
- Branch updates never accept `tenantId` or `cafeId` (strict DTOs with `forbidNonWhitelisted: true`).
- Timezone input is strictly validated against IANA timezone identifiers (`Intl.DateTimeFormat`) before being passed as a parameterized SQL value.
- Audit log metadata is recursively sanitized to strip credential/secret keys.

## 9. Implementation Sequence

1. Schema update & incremental Prisma migration (`phase5_audit_fields_and_dashboard_indexes`).
2. Centralized permissions, `PermissionsGuard`, `AuthorizationPolicyService`, and `DateRangeUtil`.
3. Enhanced `AuditService` (`actorRole`, `status`, metadata sanitization, `logInTx`).
4. `PlatformAdminModule` (controller, service, DTOs) registered in `AppModule`.
5. `DashboardModule` (Owner + Manager controllers, shared aggregation service, DTOs) registered in `AppModule`.
6. Unit tests for authorization policies, date-range/timezone calculations, audit sanitization, platform admin service, and dashboard aggregation logic.
7. Adversarial PostgreSQL E2E test suite (`apps/api/test/phase5-platform-dashboard.e2e-spec.ts`) covering all 12+ required scenarios plus cross-tenant/cross-branch parameter substitution attacks.
8. Full regression test run (all unit + all E2E suites), API & Web production builds, Swagger verification, and `docs/PHASE_5_IMPLEMENTATION_REPORT.md`.

## 10. Test Strategy

- **Unit Tests (`apps/api/src/**/*.spec.ts`):**
  - `authorization-policy.service.spec.ts` — permission matrix, role boundaries, branch scope enforcement.
  - `date-range.util.spec.ts` — daily/weekly/monthly/custom boundaries, timezone handling, half-open intervals, max range rejection, invalid timezone rejection.
  - `audit.service.spec.ts` — metadata secret redaction, `actorRole` & `status` persistence.
  - `platform-admin.service.spec.ts` — tenant/cafe/branch filtering, pagination, status transitions, no tenant/cafe reassignment.
- **Integration & Adversarial E2E Tests (`apps/api/test/phase5-platform-dashboard.e2e-spec.ts` against PostgreSQL 16):**
  - Multi-tenant fixture (2 tenants, multiple cafes, multiple branches, Super Admin, Owners, Tenant-wide Manager, Branch-assigned Manager, Cashier, Customers, Purchases, Refunds, Redemptions, Loyalty Ledger entries).
  - All 12 mandatory E2E scenarios + adversarial `tenantId`/`cafeId`/`branchId` substitution tests + suspended tenant/cafe enforcement + audit log consistency verification + Phase 4.8 accounting invariant preservation check.
- **Full Regression:** Run all existing unit tests and all 7 existing E2E suites + new Phase 5 E2E suite.
