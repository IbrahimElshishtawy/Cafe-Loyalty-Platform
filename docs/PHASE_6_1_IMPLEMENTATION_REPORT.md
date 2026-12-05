# Cafe Loyalty Platform — Phase 6.1 Implementation Report

**Phase:** Phase 6.1 — Frontend Foundation, Authentication Hardening & Permission Architecture  
**Date:** 2026-12-05  
**Scope Status:** Complete — awaiting independent review and approval before Phase 6.2  
**Backend Modifications:** None (`0` files modified under `apps/api/`)

---

## 1. Phase 0 Baseline Summary

Before making any modifications, the repository was audited at commit `6aca5a7` (`main`, clean working tree):

- **Frontend Stack:** Next.js `15.5.29` (App Router), React `19.0.0`, TypeScript `5.7.3` (`strict: true`), Tailwind CSS `v4`.
- **Baseline Typecheck & Build:** `npm run web:typecheck` (`0` errors) and `npm run web:build` (`13/13` routes) passed cleanly.
- **Baseline Frontend Tests:** None (no Vitest, Jest, or React Testing Library installed).
- **Baseline ESLint:** Not configured (`apps/web` has no `.eslintrc*` or `eslint.config.*`; `next build` performs built-in type and lint validation).
- **Anonymous Customer Session Compatibility:** Verified `apps/web/src/app/c/[cafeCode]/[branchCode]/page.tsx` and `apps/web/src/app/wallet/page.tsx` call `apiRequest` with `{ skipAuth: true }`. Ensured Phase 6.1 session-expiry redirects never trigger on customer/public routes (`/`, `/c/*`, `/wallet`, `/login`, `/register`, `/unauthorized`).
- **Authoritative Backend Permissions:** Inspected `apps/api/src/common/authorization/permissions.ts` — contains 14 exact `Permission` enum members across Platform Admin (7), Owner Dashboard (4), and Manager Dashboard (3).

---

## 2. Exact Files Changed

### 2.1 Modified Files

| File | Summary of Changes |
|---|---|
| `package.json` | Added root `"web:test": "npm --prefix apps/web run test"` script. |
| `apps/web/package.json` | Added Vitest + React Testing Library devDependencies and `"test": "vitest run"` script. |
| `apps/web/package-lock.json` | Updated lockfile for Vitest + Testing Library packages (0 vulnerabilities). |
| `apps/web/next.config.ts` | Removed `'unsafe-eval'` from production CSP; added `frame-src 'none'`, `object-src 'none'`, `worker-src 'self'`, `manifest-src 'self'`, `upgrade-insecure-requests` (production); isolated dev-only `'unsafe-eval'` and `ws:`/`wss:`. |
| `apps/web/src/services/api.ts` | Added deduplicated `onSessionExpired` / `resetSessionExpiredFlag`, distinguished permanent refresh expiry vs network errors, added `suppressSessionExpired`, `platformApiRequest` (`tenantId: null`), and `cl_active_branch_id` cleanup. |
| `apps/web/src/providers/auth-provider.tsx` | Subscribed to `onSessionExpired` (clears stale state & redirects protected routes to `/login?reason=expired` without loops or disrupting customer routes), cleared stale tenant/cafe/branch state before login/register, filtered memberships to `ACTIVE` on `ACTIVE`/`TRIAL` tenants, prevented `SUPER_ADMIN` from inheriting stale tenant context, enforced branch lock for branch-assigned `MANAGER`, and added authorized cafe/branch selection. |
| `apps/web/src/app/layout.tsx` | Mounted `ToastProvider` inside `AppPreferencesProvider`. |
| `apps/web/src/app/login/page.tsx` | Added `?reason=expired` notice banner, `?next=` deep-link preservation (sanitized & role-authorized), already-authenticated redirect, and deterministic role-based post-login redirects. |
| `apps/web/src/app/register/page.tsx` | Redirects authenticated users away when not mid-onboarding and uses `getDefaultRouteForUser` after onboarding. |
| `apps/web/src/app/dashboard/layout.tsx` | Wrapped in `RoleGuard` (`allowedTenantRoles: ['OWNER', 'MANAGER', 'CASHIER']`, `allowSuperAdmin`, `enforcePathRules`). |
| `apps/web/src/components/layout/app-shell.tsx` | Role-aware navigation (`OWNER` / `MANAGER` / minimal POS-only `CASHIER`), active-only tenant switcher, optional All Cafes support for Owner, static locked-branch badge for branch-locked managers, branch selector for tenant-wide managers, and `RoleBadge`. |

### 2.2 Created Files

| File | Purpose |
|---|---|
| `apps/web/src/lib/permissions.ts` | Exact 1:1 mirror of backend `Permission` enum and `resolveRolePermissions`, plus `hasPermission`, `hasAnyPermission`, `hasAllPermissions`, `isPlatformAdmin`, `isOwner`, `isManager`, `isBranchLockedManager`, `isTenantWideManager`, `isCashier`, `getActiveMemberships`, `getDefaultRouteForUser`, `isPathAuthorizedForUser`, `sanitizeRedirectPath`. |
| `apps/web/src/config/navigation.ts` | Declarative permission-filtered navigation configs (`ADMIN_NAV_ITEMS`, `OWNER_NAV_ITEMS`, `MANAGER_NAV_ITEMS`, `CASHIER_NAV_ITEMS`). |
| `apps/web/src/components/auth/role-guard.tsx` | Reusable `RoleGuard` preventing unauthorized rendering and child API calls, preserving deep links, and avoiding redirect loops. |
| `apps/web/src/app/unauthorized/page.tsx` | Bilingual RTL/LTR unauthorized / customer-account screen with role-appropriate navigation and Sign Out. |
| `apps/web/src/components/layout/admin-shell.tsx` | `SUPER_ADMIN` shell (clears stale tenant context; no tenant/cafe switcher). |
| `apps/web/src/app/admin/layout.tsx` | `SUPER_ADMIN`-only layout wrapper (ready for Phase 6.4 pages). |
| `apps/web/src/components/layout/manager-shell.tsx` | Manager shell (hides branch selector & shows locked badge for branch-assigned managers; authorized branch selector for tenant-wide managers). |
| `apps/web/src/app/manager/layout.tsx` | `MANAGER` & `OWNER` layout wrapper requiring `Permission.MANAGER_DASHBOARD_READ` (ready for Phase 6.3 pages). |
| `apps/web/src/components/ui/data-table.tsx` | Responsive desktop table + mobile card fallback with loading, empty, and error states. |
| `apps/web/src/components/ui/pagination.tsx` | RTL/LTR-aware `PaginationControls`. |
| `apps/web/src/components/ui/date-range-filter.tsx` | Period presets + custom date range + browser IANA timezone + `validateDateRange` (<= 366 days, `from <= to`). |
| `apps/web/src/components/ui/filter-bar.tsx` | Responsive search + filter slot + clear-filters bar. |
| `apps/web/src/components/ui/form-controls.tsx` | Accessible `Input` and `Select` with label, hint, error, and disabled states. |
| `apps/web/src/components/ui/tabs.tsx` | Accessible `Tabs` with RTL/LTR keyboard arrow navigation (`ArrowLeft`, `ArrowRight`, `Home`, `End`). |
| `apps/web/src/components/ui/toast.tsx` | Lightweight `ToastProvider` and `useToast` hook. |
| `apps/web/src/components/ui/role-badge.tsx` | Bilingual `RoleBadge` supporting all 6 effective roles. |
| `apps/web/src/hooks/use-api-query.ts` | Lightweight `useApiQuery` hook with `AbortController` and monotonic sequence guard against stale responses. |
| `apps/web/vitest.config.ts` | Vitest configuration (`jsdom`, `@vitejs/plugin-react`, `@/*` path alias). |
| `apps/web/src/test/setup.ts` | Testing Library jest-dom matchers and automatic cleanup. |
| `apps/web/src/lib/permissions.test.ts` | 6 tests: backend source parity, inactive membership denial, all 6 role redirects, redirect sanitization. |
| `apps/web/src/services/api.test.ts` | 6 tests: CSRF injection, `credentials: include`, 401->refresh->retry, deduplicated expiry notification, 409/Web Locks, `platformApiRequest` omitting `X-Tenant-Id`. |
| `apps/web/src/providers/auth-provider.test.tsx` | 5 tests: inactive membership filtering, account switching state cleanup, branch-locked manager override blocking, session-expiry redirect on protected routes, no redirect on customer `/c/*` routes. |
| `apps/web/src/components/auth/role-guard.test.tsx` | 5 tests: unauthenticated/unauthorized blocking without child API calls, authorized rendering, `ManagerShell` branch lock UI, `AppShell` minimal Cashier POS nav. |
| `apps/web/src/components/ui/shared-primitives.test.tsx` | 5 tests: `DateRangeFilter` validation, RTL/LTR & Light/Dark switching + Tabs keyboard nav, DataTable/Input/Select/Toast, `useApiQuery` stale-response guard. |
| `docs/PHASE_6_1_IMPLEMENTATION_REPORT.md` | This report. |
| `docs/PHASE_6_1_SECURITY_REVIEW.md` | Security & CSP assessment report. |

---

## 3. Verification Commands & Actual Results

| Command | Result | Details |
|---|---|---|
| `npm run web:test` | **PASS** | **5/5** test files, **27/27** tests passed (0 skipped, 0 failed) |
| `npm run web:typecheck` | **PASS** | `tsc --noEmit` exited `0` (0 errors) |
| `npm run web:build` | **PASS** | `next build` compiled cleanly (`14/14` routes including `/unauthorized`) |
| `npm run api:test` | **PASS** | **10/10** suites, **55/55** tests passed (0 skipped, 0 failed) |
| `npm run api:test:e2e` | **PASS** | **10/10** suites, **84/84** tests passed (0 skipped, 0 failed) |
| `git status --short` / `git diff --stat` | **PASS** | Zero modifications under `apps/api/`, Prisma schema, migrations, or loyalty modules |

> **Lint Note:** `apps/web` has no ESLint configuration file (`.eslintrc*` / `eslint.config.*`), so `next lint` was not run interactively; Next.js's built-in build-time lint and type validation passed during `npm run web:build`.

---

## 4. Permission Matrix Verification

`apps/web/src/lib/permissions.test.ts` reads `apps/api/src/common/authorization/permissions.ts` directly from disk and verifies:

1. All 14 `Permission` enum keys and string values match 1:1.
2. `resolveRolePermissions('SUPER_ADMIN', undefined)` grants all 14 permissions.
3. `resolveRolePermissions('USER', 'OWNER')` grants the exact 7 backend `OWNER_PERMISSIONS`.
4. `resolveRolePermissions('USER', 'MANAGER')` grants the exact 3 backend `MANAGER_PERMISSIONS`.
5. `resolveRolePermissions('USER', 'CASHIER')` and `resolveRolePermissions('USER', undefined)` grant `0` dashboard permissions.
6. Suspended/cancelled tenants and inactive memberships grant `0` permissions; staff privileges are never inferred from a tenant ID alone.

---

## 5. Remaining Risks & Deferred Dependencies

- **Deferred Backend Dependencies (Unchanged from Pre-Implementation Audit):**
  - `GAP-01`: `GET /api/v1/platform-admin/overview` (needed for full Platform Admin financial/user KPIs in Phase 6.6).
  - `GAP-02`: `/api/v1/platform-admin/users*` (needed for Phase 6.6).
  - `GAP-03`: `/api/v1/platform-admin/memberships*` (needed for Phase 6.6).
  - `GAP-04`: `GET /api/v1/platform-admin/plans` (needed for dynamic subscription plan options in Phase 6.6).
- **CSP `'unsafe-inline'` Compromise:** Documented in `docs/PHASE_6_1_SECURITY_REVIEW.md` — `'unsafe-eval'` has been removed from production, while `'unsafe-inline'` remains for Next.js 15 static-route RSC hydration until browser-verified nonce CSP can be evaluated in Phase 6.5.
- **Unresolved Critical / High Findings:** **0 Critical, 0 High.**
