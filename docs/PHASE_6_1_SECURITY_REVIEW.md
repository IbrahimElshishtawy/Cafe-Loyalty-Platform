# Cafe Loyalty Platform — Phase 6.1 Security Review

**Phase:** Phase 6.1 — Frontend Foundation, Authentication Hardening & Permission Architecture  
**Date:** 2026-12-05  
**Open Critical Findings:** **0**  
**Open High Findings:** **0**

---

## 1. Security Remediation Summary (SEC-01 through SEC-05)

| Finding ID | Prior Risk | Phase 6.1 Remediation | Verification |
|---|---|---|---|
| **SEC-01** | `script-src` included `'unsafe-eval'` unconditionally in production (`next.config.ts`). | Isolated `'unsafe-eval'` (and `ws:`/`wss:`) strictly to `NODE_ENV === 'development'`. Added `frame-src 'none'`, `object-src 'none'`, `worker-src 'self'`, `manifest-src 'self'`, and production `upgrade-insecure-requests`. | Verified in `apps/web/next.config.ts` and `npm run web:build`. |
| **SEC-02** | `dashboard/layout.tsx` had no role/permission checks; any authenticated user could mount pages and fire 403-bound API calls. | Implemented `RoleGuard`, `permissions.ts` (1:1 backend parity), and separate role-aware layouts for `/admin`, `/dashboard`, and `/manager`. Unauthorized children never mount. | Verified by `role-guard.test.tsx` (asserts child `useEffect` never executes). |
| **SEC-03** | Permanent refresh failure in `api.ts` cleared storage without notifying `AuthProvider`. | Added deduplicated `onSessionExpired` subscription in `api.ts` handled by `AuthProvider` to clear state and redirect protected routes to `/login?reason=expired` without loops or affecting customer `/c/*` and `/wallet` routes. | Verified by `api.test.ts` and `auth-provider.test.tsx`. |
| **SEC-04** | Account switching could leave stale `cl_active_tenant_id`/`cl_active_cafe_id`; `refreshSession` selected `memberships[0]` regardless of tenant/member status. | `login()` and `register()` now clear all local account/tenant/cafe/branch state before authenticating and reload `/auth/me` from the server. Memberships are strictly filtered to `status === 'ACTIVE'` and `tenant.status IN ('ACTIVE', 'TRIAL')`. | Verified by `auth-provider.test.tsx` and `permissions.test.ts`. |
| **SEC-05** | Branch-assigned `MANAGER` could be shown branch selectors; `SUPER_ADMIN` could inherit stale `X-Tenant-Id`. | `ManagerShell` & `AppShell` hide branch selectors and render a locked-branch badge when `isBranchLocked === true`; `setActiveBranchId` ignores overrides. `SUPER_ADMIN` never auto-selects a tenant, `AdminShell` clears stale tenant context, and `platformApiRequest` forces `tenantId: null`. | Verified by `auth-provider.test.tsx`, `role-guard.test.tsx`, and `api.test.ts`. |

---

## 2. Authentication & Session Lifecycle Audit

- **HttpOnly Cookies Preserved:** `cl_access` and `cl_refresh` remain browser-managed `HttpOnly` cookies; `credentials: 'include'` is enforced on all `apiRequest` and `/auth/refresh` calls.
- **No Token Storage or Leakage:** `clearStoredSession()` continues purging legacy `cl_access_token`/`cl_refresh_token` keys. No tokens are stored in `localStorage`/`sessionStorage` or printed in frontend logs/errors.
- **Double-Submit CSRF Preserved:** `api.ts` reads the live `cl_csrf` cookie before every mutating request (`POST`, `PATCH`, `PUT`, `DELETE`) and `/auth/refresh`, injecting `X-CSRF-Token`.
- **Cross-Tab Refresh & HTTP 409 Handling:** Preserved `navigator.locks.request('cl_auth_refresh_lock', ...)` and HTTP `409` concurrent-rotation recovery.
- **Deduplicated Expiry Notification:** Multiple concurrent `401` responses share one `refreshInFlight` promise; on permanent failure (`!res.ok`), `onSessionExpired` notifies subscribers exactly once per cycle. Transient network errors during refresh do not falsely log the user out.
- **Anonymous Customer Session Isolation:** Initial `/auth/me` probes pass `suppressSessionExpired: true`, customer pages pass `skipAuth: true`, and `AuthProvider` never redirects `/c/*` or `/wallet` to `/login?reason=expired`.

---

## 3. Content Security Policy (CSP) Assessment

### Current Production Policy (`apps/web/next.config.ts`)

```text
default-src 'self';
script-src 'self' 'unsafe-inline';
style-src 'self' 'unsafe-inline';
img-src 'self' data: blob: <apiOrigin> https:;
font-src 'self' data:;
connect-src 'self' <apiOrigin>;
frame-src 'none';
object-src 'none';
worker-src 'self';
manifest-src 'self';
frame-ancestors 'none';
base-uri 'self';
form-action 'self';
upgrade-insecure-requests
```

### Honest Evaluation & Documented Compromises

1. **`'unsafe-eval'` Removed in Production:** Eliminated dynamic code evaluation in production while retaining it strictly in `NODE_ENV === 'development'` for React Fast Refresh.
2. **Why This Policy Is NOT Claimed to Be a Strict Nonce CSP Yet:**
   - `script-src` retains `'unsafe-inline'` because Next.js 15 static-prerendered App Router pages (`○`, e.g., `/`, `/login`, `/register`, `/dashboard/*`, `/wallet`) emit inline RSC hydration scripts (`self.__next_f.push(...)`) at build time without per-request nonces.
   - `style-src` retains `'unsafe-inline'` because Recharts and Next.js runtime elements apply inline `style` attributes.
3. **Nonce-CSP Evaluation:**
   - Migrating `script-src` to `'nonce-<random>' 'strict-dynamic'` in Next.js 15 requires a `src/middleware.ts` generating per-request nonces AND opting the root layout into dynamic SSR (`force-dynamic` / `headers()`), converting all static routes to per-request dynamic SSR.
   - Deferring that switch to **Phase 6.5** (when Playwright E2E runs against a live Next.js production server) avoids shipping an unverified nonce policy that could silently break hydration on static routes.

---

## 4. Residual Risks

| Risk | Severity | Mitigation |
|---|---|---|
| `script-src 'unsafe-inline'` remains for Next.js 15 static RSC hydration | Medium (Accepted for Phase 6.1) | HttpOnly cookies prevent JWT theft via XSS; backend CSRF/auth remain authoritative; evaluate `middleware.ts` nonce CSP with Playwright verification in Phase 6.5. |
| Frontend permission checks are UI-only | Informational | Documented in `permissions.ts`; backend `JwtAuthGuard`, `TenantIsolationGuard`, `RolesGuard`, `PermissionsGuard`, and `AuthorizationPolicyService` remain authoritative and unchanged. |
| Cross-origin `SameSite=Lax` cookie transmission in production | Low (Deployment) | Deploy `apps/web` and `apps/api` under the same registrable domain or behind a reverse proxy with matching `CORS_ORIGIN` over HTTPS. |
