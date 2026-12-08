# Phase 6.2.5.0 Implementation Report — Branch Status Authorization Security Pre-step

**Phase:** 6.2.5.0 — Security Pre-step (Branch Status Update Authorization)  
**Date:** 2026-12-08  
**Scope:** Strictly Phase 6.2.5.0 ONLY (backend branch status authorization & tests; no frontend or Phase 6.2.5.1+ work; uncommitted per instructions)  
**Final Status:** **PASS**

---

## 1. Confirmed Root Cause

In `apps/api/src/modules/branches/branches.service.ts` (`BranchesService.update`), `PATCH /api/v1/branches/:branchId` verified branch access via `this.staffAuth.assertBranchAccess(actor, tenantId, staffRole, staffBranchId, branchId, { requireActive: false })` and then directly persisted `dto.status` (`ACTIVE` | `INACTIVE`) without verifying whether the caller held `OWNER` or `SUPER_ADMIN` privileges.

Because `BranchesController.update` permits `@TenantRoles(TenantRole.OWNER, TenantRole.MANAGER)` and `assertBranchAccess` allows both tenant-wide `MANAGER` (any branch in the tenant) and branch-locked `MANAGER` (their own assigned branch), **both tenant-wide managers and branch-locked managers could deactivate (`status: "INACTIVE"`) or reactivate branches via direct API requests**, halting POS purchases, check-ins, and reward redemptions.

---

## 2. Exact Files Changed

### Modified Files (2)
1. `apps/api/src/modules/branches/branches.service.ts` (`lines 165–207`) — After `assertBranchAccess` verifies tenant ownership and branch scope, added an explicit `if (dto.status !== undefined)` guard calling `this.staffAuth.assertOwnerOrPlatformAdmin(actor, staffRole, 'change branch status')` before any database mutation, and guarded the Prisma write against `null` (`dto.status !== undefined && dto.status !== null`).
2. `apps/api/src/modules/branches/branches.controller.ts` (`lines 79–84`) — Updated Swagger `@ApiOperation` summary on `PATCH /branches/:branchId` to document `(OWNER/SUPER_ADMIN only for status changes)`.

### Added Files (3)
1. `apps/api/src/modules/branches/branches.service.spec.ts` — Strictly typed (no `any`) unit tests covering `OWNER`, `SUPER_ADMIN`, tenant-wide `MANAGER`, branch-locked `MANAGER`, cross-branch, and cross-tenant scenarios.
2. `apps/api/test/phase6-2-5-0-branch-status-security.e2e-spec.ts` — PostgreSQL database-backed E2E tests covering all 7 required authorization & isolation scenarios, asserting both HTTP status codes and PostgreSQL `branches` table state.
3. `PHASE_6_2_5_0_IMPLEMENTATION_REPORT.md` — This report.

No frontend files, Prisma schema/migrations, or unrelated backend modules were modified.

---

## 3. Authorization Policy — Before vs. After (`PATCH /api/v1/branches/:branchId`)

| Actor | Non-Status Metadata (`name`, `address`, GPS/geofence) Before | Non-Status Metadata After | Status (`ACTIVE` / `INACTIVE`) Before | Status After |
| --- | --- | --- | --- | --- |
| `OWNER` | Allowed (`200`) | Allowed (`200`) | Allowed (`200`) | Allowed (`200`) |
| `SUPER_ADMIN` (valid matching `X-Tenant-Id`) | Allowed (`200`) | Allowed (`200`) | Allowed (`200`) | Allowed (`200`) |
| `SUPER_ADMIN` (missing `X-Tenant-Id` / wrong tenant) | Rejected (`400` / `404`) | Rejected (`400` / `404`) | Rejected (`400` / `404`) | Rejected (`400` / `404`) |
| Tenant-wide `MANAGER` (`branchId = null`) | Allowed (`200`) | Allowed (`200`) | **Allowed (`200` — vulnerability)** | **Forbidden (`403`, DB unchanged)** |
| Branch-locked `MANAGER` (own `staffBranchId`) | Allowed (`200`) | Allowed (`200`) | **Allowed (`200` — vulnerability)** | **Forbidden (`403`, DB unchanged)** |
| Branch-locked `MANAGER` (other branch) | Forbidden (`403`) | Forbidden (`403`) | Forbidden (`403`) | **Forbidden (`403`, DB unchanged)** |
| Cross-tenant `OWNER` | Rejected (`404` / `403`) | Rejected (`404` / `403`) | Rejected (`404` / `403`) | **Rejected (`404` / `403`, DB unchanged)** |
| `CASHIER` / non-member `USER` | Forbidden (`403`) | Forbidden (`403`) | Forbidden (`403`) | **Forbidden (`403`, DB unchanged)** |

---

## 4. Security Decisions & Trade-offs

- **Service-Layer Enforcement:** Reused `StaffAuthorizationService.assertOwnerOrPlatformAdmin` inside `BranchesService.update` (mirroring Phase 6.2.4.1's Cafe status policy) so any direct API call or internal service invocation is protected regardless of UI visibility.
- **Order of Checks:** `assertBranchAccess` runs first (validating `where: { id: branchId, tenantId, deletedAt: null }` and branch-locked scope), followed immediately by `assertOwnerOrPlatformAdmin` when `dto.status !== undefined` — before `prisma.branch.update` or `auditService.log`.
- **Preserved Manager Capabilities:** Tenant-wide managers (any branch in tenant) and branch-locked managers (own assigned branch only) retain the ability to update permitted operational metadata (`name`, `address`, `geofenceRadius`, GPS/check-in tuning) when `status` is absent.
- **Atomicity on Combined Payloads:** If a manager sends both permitted metadata and `status` in the same `PATCH` body (e.g., `{ name: "Should Not Save", status: "INACTIVE" }`), the entire request is rejected with `403` and neither `name` nor `status` is modified in PostgreSQL.

---

## 5. E2E & Regression Test Results

### New Phase 6.2.5.0 DB-Backed E2E Suite (`test/phase6-2-5-0-branch-status-security.e2e-spec.ts`)
- **Result:** **PASS — 1/1 suite, 7/7 tests passed**, 0 skipped, 0 failed.
  1. `OWNER` changes branch status (`INACTIVE` and back to `ACTIVE`) → `200`, PostgreSQL `status` verified after each transition.
  2. `SUPER_ADMIN` missing `X-Tenant-Id` → `400`; wrong `X-Tenant-Id` (Tenant B for Tenant A branch) → `404` (DB unchanged); matching `X-Tenant-Id` → `200` (`INACTIVE` and restored to `ACTIVE`, DB verified).
  3. Tenant-wide `MANAGER` sending `{ name: "Should Not Save", status: "INACTIVE" | "ACTIVE" }` → `403`, PostgreSQL `name` and `status` verified unchanged.
  4. Branch-locked `MANAGER` sending `{ name: "Should Not Save", status: "INACTIVE" | "ACTIVE" }` on own branch → `403`, PostgreSQL `name` and `status` verified unchanged.
  5. Branch-locked `MANAGER` attempting metadata or status update on another branch (`Branch A2`) → `403`, PostgreSQL `Branch A2` verified unchanged.
  6. Cross-tenant `OWNER` (with Tenant B header → `404`, with Tenant A header → `403`), `CASHIER` (`403`), and non-member `USER` (`403`) → all rejected, PostgreSQL verified unchanged.
  7. Permitted non-status metadata updates (`name`, `address`, `geofenceRadius`) for both tenant-wide `MANAGER` (`Branch A2`) and branch-locked `MANAGER` (own `Branch A1`) → `200`, PostgreSQL updated and `status` remained `ACTIVE`.

### Full Backend Regression & Build Verification
| Command | Result | Suites | Tests | Notes |
| --- | --- | --- | --- | --- |
| `npm run api:build` | **PASS** | — | — | Exit code 0 (`nest build`) |
| `npm run api:test` | **PASS** | 12/12 passed | **92/92 passed** | Includes new `branches.service.spec.ts` (9 tests) |
| `npm run api:test:e2e` | **PASS** | 12/12 passed | **111/111 passed** | All Phase 1–6.2.5.0 E2E suites green (including branch, tenant, dashboard, manager-dashboard, cafe remediation) |

No skipped, focused, disabled, or weakened tests were introduced.

---

## 6. Remaining Risks & Limitations

- **Frontend UI parity (deferred to Phase 6.2.5.1):** The legacy `apps/web/src/app/dashboard/branches/page.tsx` still renders a branch status `<select>` to managers (which now safely receives `403` from the backend). Hiding status controls for non-owners and adding a `ConfirmDialog` for owners is scheduled for Phase 6.2.5.1.
- **Jest open-handle worker teardown notice (Low, pre-existing):** Pre-existing unit-test teardown notice in `npm run api:test` unrelated to `BranchesService`.

---

## 7. Final Acceptance Gate

**PASS** — All Phase 6.2.5.0 requirements and PostgreSQL-backed E2E security assertions are satisfied with zero regressions. Stopping here for independent audit; Phase 6.2.5.1 has not been started.
