# Phase 1 — Repository Audit & Compatibility Report

**Project:** Cafe Loyalty Platform (Monorepo: `apps/api` NestJS + Prisma + PostgreSQL, `apps/web` Next.js 15 + React 19 + Tailwind CSS v4)  
**Scope:** Anonymous Customer Registration, Static Cafe QR, GPS Check-in Verification, Cashier Fallback Visit Pass, Atomic Visit-to-Loyalty Engine Integration, and Responsive Web Experience.

---

## 1. Existing Architecture Inventory

### 1.1 Database Schema (`apps/api/prisma/schema.prisma`)
6 incremental migrations are currently applied and up to date against PostgreSQL (`localhost:5433/cafe_loyalty_db`):
- **Core Identity & Auth:**
  - `User` (`users`): UUID primary key, `fullName`, optional unique `email`, optional unique `phone`, non-nullable `passwordHash`, `platformRole` (`USER` | `SUPER_ADMIN`), `status` (`ACTIVE` | `SUSPENDED` | `DELETED`), soft delete (`deletedAt`).
  - `RefreshToken` (`refresh_tokens`): Family-scoped rotation (`familyId`, `replacedByTokenId`, `tokenHash` unique, `usedAt`, `revokedAt`, `expiresAt`).
- **Multi-Tenancy & Cafe Hierarchy:**
  - `Tenant` -> `Cafe` -> `Branch` -> `TenantMember` (`OWNER`, `MANAGER`, `CASHIER`, optional `branchId`).
  - `Branch` already contains `latitude` (`Decimal(10,7)`), `longitude` (`Decimal(10,7)`), `geofenceRadius` (`Int`, default 200), `status` (`ACTIVE` | `INACTIVE`).
- **Memberships & Loyalty Engine:**
  - `Membership` (`memberships`): `@@unique([cafeId, customerId])`, `@@unique([tenantId, membershipNumber])`, `status` (`ACTIVE` | `SUSPENDED` | `DEACTIVATED` | `REVOKED`). Acts as the canonical per-(customer, cafe) concurrency lock row (`SELECT ... FROM memberships WHERE id = ... FOR UPDATE`).
  - `LoyaltyProgram` (`loyalty_programs`) & `LoyaltyProgramVersion`: Supports `POINTS_BASED`, `VISITS_BASED`, `SPENDING_BASED`, partial unique index `loyalty_programs_one_active_per_cafe`.
  - `LoyaltyAccount` (`loyalty_accounts`): `@@unique([cafeId, customerId])`, `pointsBalance`, `outstandingDeficit`, `lifetimePoints`, `lifetimeRedeemed`.
  - `LoyaltyTransaction` (`loyalty_transactions`): Append-only ledger (`EARN`, `REDEEM`, `REFUND`, `ADJUSTMENT`, `EXPIRE`).
  - `LoyaltyPointBucket` (`loyalty_point_buckets`) & `LoyaltyPointAllocation`: Strict FIFO point expiration and consumption (`expires_at ASC NULLS LAST, created_at ASC`), deficit absorption, and full conservation accounting.
  - `CustomerLoyaltyProgress` & `LoyaltyProgressEvent`: Visit-based and spending-based progress tracking.
  - `Reward` & `RewardRedemption`: Cafe-scoped idempotency (`@@unique([cafeId, idempotencyKey])`), FIFO bucket redemption, concurrent redemption protection.
- **QR & Visits:**
  - `QrToken` (`qr_tokens`): Stores SHA-256 `tokenHash` + versioned AES-256-GCM `tokenCiphertext` for `BRANCH_STATIC` and `CUSTOMER_STATIC` tokens, with partial unique indexes for one active token per branch/customer.
  - `CustomerVisit` (`customer_visits`) & `VisitEvent` (`visit_events`): Currently supports `PENDING_CONFIRMATION` -> `CONFIRMED` | `EXPIRED` | `CANCELLED`, with `source` (`BRANCH_QR_SCAN`, `MANUAL_STAFF`).
- **Security, Rate Limiting & Audit:**
  - `AuditLog` (`audit_logs`): Indexed by `tenantId`, `actorId`, `entityType/entityId`, `action`, `status`, `createdAt`.
  - `RateLimitEntry` (`rate_limit_entries`): PostgreSQL-backed `PostgresThrottlerStorage` for distributed rate limiting.

### 1.2 Existing Security & Guard Infrastructure
- **Global Guards (`AppModule`):** `ThrottlerGuard` -> `CsrfGuard` -> `JwtAuthGuard`.
- **Cookie & CSRF (`cookie.util.ts`, `csrf.guard.ts`):** HttpOnly `cl_access` / `cl_refresh` cookies + double-submit `cl_csrf` cookie + `X-CSRF-Token` header verification using `timingSafeEqual`.
- **Tenant & Staff Authorization (`tenant-isolation.guard.ts`, `staff-authorization.service.ts`):** Enforces `X-Tenant-Id` UUID validation, active tenant status, active `TenantMember` status, and strict branch scoping (`assertBranchAccess`, `assertCafeAccess`) for `CASHIER` and branch-scoped `MANAGER` roles.
- **Cryptography (`crypto.util.ts`):** `sha256`, `generateSecureToken`, versioned AES-256-GCM keyring.

### 1.3 Existing Frontend (`apps/web`)
- Next.js 15 App Router, React 19, Tailwind CSS v4, `lucide-react`, `qrcode.react`.
- `AppPreferencesProvider` provides built-in Arabic RTL (`ar`) / English LTR (`en`) switching and light/dark themes.
- `api.ts` already uses `credentials: 'include'`, `X-CSRF-Token` from `cl_csrf` cookie, and **zero** token storage in `localStorage`.
- Existing pages are staff/admin dashboard routes (`/login`, `/register`, `/dashboard/*`). No customer-facing QR landing, GPS check-in, or customer wallet pages exist yet.

### 1.4 Existing Test Suite Baseline
- **Unit tests:** 9/9 suites passing (50/50 tests).
- **E2E tests:** 9 database-backed suites covering Phases 1–5.1. All will be preserved untouched and executed in verification.

---

## 2. Reusable Components vs. Required Incremental Additions

| Area | Reuse Existing | Incremental Addition Required |
|---|---|---|
| Customer Identity | `User` model (referenced by `Membership`, `LoyaltyAccount`, `CustomerVisit`, `RewardRedemption`) | Make `User.passwordHash` nullable; add `User.isAnonymous` (`Boolean @default(false)`). Reject password login for anonymous users. |
| Anonymous Sessions | `CsrfGuard`, `cookie.util.ts`, `crypto.util.ts`, `PostgresThrottlerStorage` | Add `AnonymousSession` model (token hash only, rotation family, expiration, revocation, idempotency key, pre-registration support with nullable `customerId`). Add `cl_cust_session` HttpOnly cookie and integrate into `JwtAuthGuard` & `CsrfGuard`. |
| Static Cafe QR | `Cafe`, `Branch`, `QrToken` | Add non-secret opaque `publicCode` on `Cafe` and `Branch` (backfilled in migration) + per-branch check-in config fields (`checkinRadiusMeters=50`, `checkinMaxAccuracyMeters=50`, `checkinMaxLocationAgeSeconds=15`, `checkinChallengeTtlSeconds=120`). |
| Visit Challenge | `CustomerVisit`, `VisitEvent` | Add `VisitChallenge` model bound to `sessionId`, `tenantId`, `cafeId`, `branchId`, with single-use `CONSUMED` transition and 2-minute default TTL. |
| GPS Verification | `Branch.latitude`, `Branch.longitude` | Add server-side Haversine verification service, accuracy/staleness/bounds validation, anti-abuse impossible-travel & cooldown checks. Never store raw customer coordinates. |
| Cashier Fallback | `StaffAuthorizationService.assertBranchAccess`, `AuditService` | Add `VisitPass` model (single-use, 60–120s TTL, bound to `sessionId`, `cafeId`, `branchId`, `issuedByCashierId`, `challengeId`), fallback QR code bound to challenge/session, configurable cashier issuance limits & anomaly logging. |
| Atomic Visit & Points | `LoyaltyEngineService`, `LoyaltyExpirationService`, `Membership` `FOR UPDATE` lock, `LoyaltyAccount`, `LoyaltyPointBucket`, `CustomerLoyaltyProgress` | Extend `VisitSource` enum (`GPS_SELF_CHECKIN`, `CASHIER_FALLBACK`), add `CustomerVisit.idempotencyKey` (`@@unique([cafeId, idempotencyKey])`) & `verificationMethod`, add optional `pointsPerVisit` to `PointsProgramConfig` (default 10 when configured or fallback), and award points/visits atomically inside the check-in transaction. |
| Customer Web UI | `AppPreferencesProvider` (RTL/LTR), `api.ts` (cookie + CSRF), `qrcode.react` | Add `/c/[cafeCode]/[branchCode]` (QR landing, anonymous registration, GPS check-in, cashier fallback) and `/wallet` (multi-cafe wallet, points/visit history, rewards), plus Cashier Fallback approval UI in `/dashboard/qr`. |

---

## 3. Compatibility & Safety Assessment

- **Zero Breaking Changes:** All existing staff/admin endpoints, JWT auth flows, purchase/refund/redemption FIFO logic, and database constraints remain intact.
- **No Duplicate Entities:** Anonymous customers are `User` records with `isAnonymous = true`, reusing `Membership`, `LoyaltyAccount`, `LoyaltyTransaction`, `LoyaltyPointBucket`, `CustomerLoyaltyProgress`, `CustomerVisit`, and `RewardRedemption`.
- **Pre-Registration Isolation:** Unregistered visitors receive a temporary `AnonymousSession` (`customerId = null`) upon QR scan; a `User` row is only created when the customer explicitly registers their display name or completes a check-in, preventing database bloat from abandoned QR scans.
- **Account Recovery Limitation (Documented):** Because anonymous accounts have no email, phone, OTP, or password, clearing browser cookies or switching devices permanently severs access to the anonymous session. No self-service account recovery is possible without future optional credential linking.
