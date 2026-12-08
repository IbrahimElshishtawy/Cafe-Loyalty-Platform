# Phase 6.2.4.1 Remediation Report — Cafe Management Security & Acceptance Preparation

**Phase:** 6.2.4.1 — Security Remediation & Independent Acceptance Preparation  
**Baseline Commit:** `2c52870` (`main`)  
**Date:** 2026-12-08  
**Scope:** Strictly AUD-6.2.4-H1, AUD-6.2.4-M1, AUD-6.2.4-M2, AUD-6.2.4-M3, and AUD-6.2.4-L1 (no Phase 6.2.5 work, uncommitted per instructions)  
**Final Verdict:** **PASS**

---

## 1. Executive Summary

All five findings from the Phase 6.2.4 Independent Acceptance Audit (`AUD-6.2.4-H1`, `M1`, `M2`, `M3`, `L1`) have been remediated and verified with backend database-backed E2E tests, backend unit tests, frontend unit/component/race-condition tests, TypeScript checks, and production builds:

- **`AUD-6.2.4-H1` (HIGH — Backend):** Restricted `PATCH /api/v1/cafes/:cafeId` `status` mutations (`ACTIVE`, `INACTIVE`, `SUSPENDED`) to `OWNER` and `SUPER_ADMIN` (with valid `X-Tenant-Id`) inside `CafesService.update` via `StaffAuthorizationService.assertOwnerOrPlatformAdmin`. Tenant-wide `MANAGER` retains metadata updates (`name`, `description`, `logoUrl`) when `status` is absent, and receives `403 Forbidden` with zero DB mutation whenever `status` is supplied.
- **`AUD-6.2.4-M1` (MEDIUM — Frontend):** Hardened `AuthProvider` so only `status === "ACTIVE"` cafes can be selected or returned as `activeCafe`; `loadCafesForTenant` never restores an `INACTIVE`/`SUSPENDED` cafe from `localStorage`; `setActiveCafeId` rejects inactive/suspended cafes, preserves branch-locked manager restrictions, and synchronously clears `branches`, `selectedBranchId`, and `localStorage.cl_active_branch_id` before fetching the newly selected cafe's branches.
- **`AUD-6.2.4-M2` (MEDIUM — Backend & Frontend):** Enforced exact PostgreSQL `Decimal(10, 2)` bounds (`1.00`..`99999999.99`, max 2 decimal places) using BigInt minor-unit arithmetic without `Number` as the authoritative validator, serialized `amountPerPoint` as an exact decimal string in JSON payloads, persisted `new Prisma.Decimal(dto.amountPerPoint)` in `CafesService.create`, and rejected out-of-range/malformed values with `400 Bad Request` on the backend (preventing 500 DB overflow).
- **`AUD-6.2.4-M3` (MEDIUM — Frontend Tests):** Added deterministic deferred-promise async race-condition tests covering Tenant switch race (A), concurrent `refreshCafes()` race (B), failed post-mutation refresh (C), and `CafeDetailDrawer` stale response race (D).
- **`AUD-6.2.4-L1` (LOW — Frontend):** Added backward-compatible `{ throwOnError?: boolean }` to `refreshCafes()` and updated `CafeManagementPage` so a successful mutation followed by a failed context refresh emits both a mutation success toast and a separate non-blocking stale-context warning toast without corrupting `AuthProvider` state.

---

## 2. Findings & Remediation Summary

| Finding ID | Severity | Status | Remediation Summary |
| --- | --- | --- | --- |
| `AUD-6.2.4-H1` | HIGH | Remediated & Verified | Added `StaffAuthorizationService.assertOwnerOrPlatformAdmin` and enforced it in `CafesService.update` whenever `dto.status !== undefined`. Verified by 10 unit assertions + 9 DB-backed E2E scenarios asserting HTTP status & DB state. |
| `AUD-6.2.4-M1` | MEDIUM | Remediated & Verified | Updated `loadCafesForTenant`, `refreshCafes`, `setActiveCafeId`, and `activeCafe` in `auth-provider.tsx`. Verified by 8 dedicated tests. |
| `AUD-6.2.4-M2` | MEDIUM | Remediated & Verified | Added `AmountPerPointDecimalConstraint` in `cafe.dto.ts`, `Prisma.Decimal` persistence in `cafes.service.ts`, and `parseDecimalAmountPerPoint` (string output, BigInt bounds `100n..9999999999n`) in `cafe-validation.ts`. Verified by unit, E2E, and frontend serialization tests. |
| `AUD-6.2.4-M3` | MEDIUM | Remediated & Verified | Added deterministic deferred-promise tests for Scenarios A, B, C, and D verifying actual state and rendered UI. |
| `AUD-6.2.4-L1` | LOW | Remediated & Verified | Added optional `throwOnError` to `refreshCafes()` and separated mutation success toast from non-blocking refresh warning toast in `CafeManagementPage`. Verified by regression tests. |

---

## 3. Exact Changed Files & Relevant Code Locations

### Modified Files (8)
1. `apps/api/src/common/services/staff-authorization.service.ts` (lines 262–283) — Added `assertOwnerOrPlatformAdmin()` explicitly restricting owner-only actions to `OWNER` / `SUPER_ADMIN`.
2. `apps/api/src/modules/cafes/cafes.service.ts` (lines 2, 38–42, 146–161) — Enforced `assertOwnerOrPlatformAdmin` when `dto.status !== undefined` in `update()`; persisted `new Prisma.Decimal(dto.amountPerPoint)` in `create()`.
3. `apps/api/src/modules/cafes/cafes.controller.ts` (lines 86–92) — Updated Swagger `@ApiOperation` summary on `PATCH /cafes/:cafeId` to reflect metadata vs. owner-only status authorization.
4. `apps/api/src/modules/cafes/dto/cafe.dto.ts` (lines 1–86) — Replaced `@IsNumber() @Min(1)` on `CreateCafeDto.amountPerPoint` with BigInt minor-unit `AmountPerPointDecimalConstraint` (`1.00`..`99999999.99`, max 2 decimals) accepting exact decimal strings (and finite numbers for backward compatibility).
5. `apps/web/src/types/dashboard.ts` (line 352) — Updated `CreateCafePayload.amountPerPoint` to `string` for exact decimal JSON serialization.
6. `apps/web/src/lib/cafe-validation.ts` (lines 30–68, 108–120) — Replaced `Number`-based `parseDecimalAmountAtLeastOne` with BigInt-only `parseDecimalAmountPerPoint` enforcing `1.00`..`99999999.99` and returning exact decimal strings.
7. `apps/web/src/providers/auth-provider.tsx` (lines 91, 197–202, 347–436, 480–517, 597–599) — Remediated `AUD-6.2.4-M1` active cafe / synchronous branch reset rules and `AUD-6.2.4-L1` backward-compatible `refreshCafes({ throwOnError })`.
8. `apps/web/src/components/cafes/cafe-management-page.tsx` (lines 83–115) — Distinguished mutation success toast from non-blocking refresh-failure warning toast via `Promise.allSettled([refetch(), refreshCafes({ throwOnError: true })])`.
9. `apps/web/src/providers/auth-provider.test.tsx` — Added M1 (8 scenarios) and M3 (Scenarios A & B) tests.
10. `apps/web/src/components/cafes/cafe-management-page.test.tsx` — Updated M2 JSON payload assertion (`"12.50"`) and added M3 (Scenarios C & D) and L1 tests.

### Added Files (4)
1. `apps/api/src/modules/cafes/cafes.service.spec.ts` — Unit tests for `CafesService.update` authorization matrix and `CreateCafeDto` decimal validation/persistence.
2. `apps/api/test/phase6-2-4-1-cafe-remediation.e2e-spec.ts` — Database-backed E2E tests for all 9 H1 scenarios and all M2 valid/invalid decimal boundary cases, verifying both HTTP responses and PostgreSQL records.
3. `apps/web/src/lib/cafe-validation.test.ts` — Unit tests for all M2 boundary values and exact JSON payload serialization.
4. `PHASE_6_2_4_1_REMEDIATION_REPORT.md` — This report.

Deleted files: **0**. Prisma migrations/schema modified: **0**. Previous phase files modified: **0**.

---

## 4. Backend Authorization Matrix (Before vs. After)

Endpoint: `PATCH /api/v1/cafes/:cafeId`

| Actor | Metadata (`name`, `description`, `logoUrl`) Before | Metadata After | Status (`ACTIVE` / `INACTIVE` / `SUSPENDED`) Before | Status After |
| --- | --- | --- | --- | --- |
| `OWNER` | Allowed (200) | Allowed (200) | Allowed (200) | Allowed (200) |
| `SUPER_ADMIN` (valid `X-Tenant-Id`) | Allowed (200) | Allowed (200) | Allowed (200) | Allowed (200) |
| `SUPER_ADMIN` (missing `X-Tenant-Id`) | Rejected (400) | Rejected (400) | Rejected (400) | Rejected (400) |
| Tenant-wide `MANAGER` (`branchId === null`) | Allowed (200) | Allowed (200) | **Allowed (200 — H1 bug)** | **Forbidden (403, DB unchanged)** |
| Branch-locked `MANAGER` (`branchId !== null`) | Forbidden (403) | Forbidden (403) | Forbidden (403) | Forbidden (403, DB unchanged) |
| `CASHIER` | Forbidden (403) | Forbidden (403) | Forbidden (403) | Forbidden (403, DB unchanged) |
| `USER` (non-member) | Forbidden (403) | Forbidden (403) | Forbidden (403) | Forbidden (403, DB unchanged) |

---

## 5. Decimal(10, 2) Validation & Exact Serialization Behavior

- **Schema:** `LoyaltyRule.amountPerPoint Decimal @default(10) @db.Decimal(10, 2)` (unchanged; max value `99999999.99`, min business value `1.00`).
- **Frontend (`cafe-validation.ts`):** Validates `/^\d+(?:\.\d{1,2})?$/` and converts whole/fractional digits to `BigInt` minor units (`100n <= minor <= 9999999999n`) without ever calling `Number()`. Emits exact decimal strings in JSON (`"1"`, `"1.00"`, `"12.50"`, `"99999999.99"`).
- **Backend (`cafe.dto.ts` & `cafes.service.ts`):** `Transform` preserves trimmed strings (and safely converts finite numeric inputs from legacy callers to strings); `AmountPerPointDecimalConstraint` validates regex + `BigInt` minor-unit range `100n..9999999999n`, returning `400 Bad Request` on invalid inputs (`100000000`, `99999999.999`, `99999999999999999.99`, `0`, `-1`, `-10.50`, `"not-a-number"`, `"10."`, `".50"`). `CafesService.create` stores `new Prisma.Decimal(dto.amountPerPoint)` directly into PostgreSQL without float drift.

---

## 6. Race-Condition Tests & Results (`AUD-6.2.4-M3`)

All 4 deterministic deferred-promise scenarios passed:

- **Scenario A (Tenant switch race):** Held Tenant A `refreshCafes()` unresolved → switched to Tenant B → resolved Tenant B first → resolved stale Tenant A afterward → verified `activeTenantId`, `cafes`, `selectedCafeId`, and `branches` remained Tenant B's data (`auth-provider.test.tsx`).
- **Scenario B (Concurrent refresh race):** Started `refreshCafes()` A and B concurrently → resolved B first → resolved stale A afterward → verified `cafes` and `selectedCafeId` remained B's latest data (`auth-provider.test.tsx`).
- **Scenario C (Failed post-mutation refresh):** Created cafe (201) → `refreshCafes` returned 500 → verified both success toast and warning toast rendered while existing `AuthProvider` `selectedCafeId` and `cafes` remained uncorrupted (`cafe-management-page.test.tsx`).
- **Scenario D (`CafeDetailDrawer` race):** Opened Cafe Alpha details (deferred unresolved) → closed drawer and opened Cafe Beta details → Cafe Beta rendered → resolved stale Cafe Alpha response afterward → verified Cafe Beta details remained displayed and stale Alpha details never appeared (`cafe-management-page.test.tsx`).

---

## 7. Mutation & Refresh Feedback Behavior (`AUD-6.2.4-L1`)

- `refreshCafes(options?: { throwOnError?: boolean })` remains 100% backward-compatible (defaults to `throwOnError: false`).
- On `createCafe` / `updateCafe` success in `CafeManagementPage`, a `success` toast is shown immediately for the saved mutation, followed by `Promise.allSettled([refetch(), refreshCafes({ throwOnError: true })])`.
- If `refreshCafes` rejects, a separate non-blocking `warning` toast informs the user that the change was saved but the active cafe context may be stale.
- If the mutation itself fails, the modal displays the backend error in `ErrorBanner`, preserves all form inputs, and emits neither success nor warning toasts.

---

## 8. Complete Verification & Test Results

| Command | Result | Suites / Files | Tests | Skipped / Failed |
| --- | --- | --- | --- | --- |
| `npm run api:test` | **PASS** | 11 passed (11) | **83 passed (83)** | 0 skipped, 0 failed |
| `npm --prefix apps/api run test:e2e -- test/phase6-2-4-1-cafe-remediation.e2e-spec.ts` | **PASS** | 1 passed (1) | **20 passed (20)** | 0 skipped, 0 failed |
| `npm run api:test:e2e` | **PASS** | 11 passed (11) | **104 passed (104)** | 0 skipped, 0 failed |
| `npm run api:build` | **PASS** | — | — | Exit code 0 |
| `npm run web:test` | **PASS** | 10 passed (10) | **112 passed (112)** | 0 skipped, 0 failed |
| `npm run web:typecheck` | **PASS** | — | — | Exit code 0 |
| `npm run web:build` | **PASS** | 16/16 pages | — | Exit code 0 (`/dashboard/cafes`: 11.1 kB / 128 kB First Load JS) |

No skipped, focused (`.only`), disabled, or weakened tests exist in any modified or added test suite.

---

## 9. Git State & Diff Summary

- **Starting Git Status:** Clean working tree at commit `2c52870` (`main`).
- **Ending Git Status:** Uncommitted remediation changes only (not committed per instructions); no generated files or build artifacts tracked/changed; no Phase 6.2.1–6.2.3 files unintentionally modified.
  - **Modified (10):**
    - `apps/api/src/common/services/staff-authorization.service.ts`
    - `apps/api/src/modules/cafes/cafes.controller.ts`
    - `apps/api/src/modules/cafes/cafes.service.ts`
    - `apps/api/src/modules/cafes/dto/cafe.dto.ts`
    - `apps/web/src/components/cafes/cafe-management-page.test.tsx`
    - `apps/web/src/components/cafes/cafe-management-page.tsx`
    - `apps/web/src/lib/cafe-validation.ts`
    - `apps/web/src/providers/auth-provider.test.tsx`
    - `apps/web/src/providers/auth-provider.tsx`
    - `apps/web/src/types/dashboard.ts`
  - **Added (4):**
    - `apps/api/src/modules/cafes/cafes.service.spec.ts`
    - `apps/api/test/phase6-2-4-1-cafe-remediation.e2e-spec.ts`
    - `apps/web/src/lib/cafe-validation.test.ts`
    - `PHASE_6_2_4_1_REMEDIATION_REPORT.md`
  - **Deleted (0):** None.

---

## 10. Remaining Risks & Deferred Work

- **Clearing an existing `logoUrl` to `null` (Low, pre-existing backend DTO behavior):** `UpdateCafeDto.logoUrl` uses `@IsUrl()` without explicit `null` support; frontend omits empty `logoUrl` on update to prevent 400 errors.
- **Vitest CJS config warning (Low, pre-existing):** Non-fatal Vite advisory regarding ESM syntax in `apps/web/vitest.config.ts`.

---

## 11. Final Verdict

**PASS**

All Phase 6.2.4 audit findings (`AUD-6.2.4-H1`, `M1`, `M2`, `M3`, `L1`) are remediated and verified across the full backend unit/E2E suites and frontend test/typecheck/build gates with zero regressions. Stopping here; Phase 6.2.5 has not been started.
