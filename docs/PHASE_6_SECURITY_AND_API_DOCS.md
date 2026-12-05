# Anonymous Customer & Secure GPS Check-in — Architecture, API, Security & Deployment Guide

## 1. Architecture Overview

The Anonymous Customer & Secure QR-Based Visit Verification system extends the existing Cafe Loyalty Platform monorepo without duplicating core entities (`User`, `Membership`, `LoyaltyAccount`, `LoyaltyTransaction`, `LoyaltyPointBucket`, `CustomerLoyaltyProgress`, `CustomerVisit`, `AuditLog`).

### Key Flows
1. **Static Cafe/Branch QR Landing (`/c/:cafeCode/:branchCode`)**
   - Public URL contains only non-secret opaque codes (`Cafe.publicCode`, `Branch.publicCode`).
   - Backend resolves Tenant, Cafe, Branch, ownership (`branch.cafeId === cafe.id`), active statuses, and active `LoyaltyProgram`.
   - Frontend never supplies authoritative `cafeId`, `branchId`, `tenantId`, distance, or points.
2. **Pre-Registration & Anonymous Sessions (`AnonymousSession`)**
   - Visitors receive a temporary pre-registration session (`customerId = null`, HttpOnly `cl_cust_session` cookie + double-submit `cl_csrf` cookie).
   - A `User` row (`isAnonymous = true`, `passwordHash = null`) is only created when the customer explicitly registers their display name or completes a verified check-in, preventing abandoned customer rows.
   - Only SHA-256 hashes of 256-bit cryptographically random tokens are stored in `anonymous_sessions.token_hash`.
   - Family-scoped token rotation (`POST /api/v1/customer-auth/rotate`) detects token reuse and revokes the entire session family.
3. **Visit Challenge (`VisitChallenge`)**
   - Short-lived (default 120s, configurable), single-use, bound to `sessionId` and `branchId`.
   - Consumed atomically via `UPDATE ... WHERE id = ... AND status = 'ACTIVE' AND expires_at > now`.
4. **Server-Side GPS Verification (`gps.util.ts`, `CheckinService`)**
   - Browser calls `navigator.geolocation.getCurrentPosition` once during check-in (`enableHighAccuracy: true`, `maximumAge: 0`).
   - Server validates finite coordinates (rejects Null Island `0,0` and out-of-range), `accuracyMeters <= 50m`, location age `<= 15s`, future timestamp skew `<= 5s`, and Haversine distance against authoritative `Branch.latitude`/`Branch.longitude` (`<= 50m`).
   - Anti-abuse impossible travel detection blocks rapid cross-branch jumps (> 5km within 5 minutes).
   - GPS does **not** claim to guarantee physical presence; it is a defense-in-depth convenience check backed by cooldowns, anomaly detection, and Cashier Fallback.
5. **Cashier Fallback (`VisitPass`)**
   - When GPS is denied/unavailable/inaccurate, customer generates a temporary fallback QR (`fb_<random>`, hashed in `visit_challenges.fallback_code_hash`).
   - Authorized cashier (`CASHIER`, `MANAGER`, `OWNER`, `SUPER_ADMIN`) scans/submits it to `POST /api/v1/checkin/fallback/issue-pass`.
   - Backend validates `TenantIsolationGuard` + `StaffAuthorizationService.assertBranchAccess` (strictly blocking cross-branch and cross-tenant issuance), enforces configurable hourly/daily cashier issuance limits, logs anomalies, and issues a single-use `VisitPass` (TTL 60–120s, default 90s) bound to `sessionId`, `cafeId`, `branchId`, and `issuedByCashierId`.
   - Customer redeems the pass via `POST /api/v1/checkin/fallback/redeem`; backend enforces `pass.sessionId === currentSession.id` and atomically consumes both `VisitPass` and `VisitChallenge`.
6. **Atomic Visit & Loyalty Awarding**
   - Serialized by canonical `SELECT id, status FROM memberships WHERE id = ... FOR UPDATE` row lock.
   - Enforces cafe-scoped `@@unique([cafeId, idempotencyKey])` with `requestHash` payload fingerprinting and branch visit cooldown.
   - Awards points via `LoyaltyAccount` + `LoyaltyTransaction` (`EARN`) + `LoyaltyPointBucket` (settling expired buckets and absorbing deficits identically to `PurchasesService`) or increments `CustomerLoyaltyProgress` + `LoyaltyProgressEvent` for `VISITS_BASED` programs.

---

## 2. REST API Endpoints (`/api/v1`)

### Customer Anonymous Auth (`/customer-auth`)
| Method | Endpoint | Auth | CSRF | Description |
|---|---|---|---|---|
| `POST` | `/customer-auth/pre-session` | Public | Bootstrap | Create or reuse temporary pre-registration session cookie (`cl_cust_session` + `cl_csrf`). |
| `POST` | `/customer-auth/register` | Public | If cookie present | Register anonymous customer with `displayName` only. Supports `idempotencyKey`. Rate-limited. |
| `POST` | `/customer-auth/rotate` | Cookie | Required (`X-CSRF-Token`) | Rotate session token within `familyId`; revokes family on reuse. |
| `POST` | `/customer-auth/logout` | Cookie | Required (`X-CSRF-Token`) | Revoke current family (or `allDevices: true`) and clear cookies. |
| `GET` | `/customer-auth/session` | Cookie (optional) | N/A | Inspect session state (`authenticated`, `isPreSession`, `customer.displayName`, `expiresAt`). Never returns raw tokens. |

### Static QR, GPS Check-in & Cashier Fallback (`/checkin`)
| Method | Endpoint | Auth | CSRF | Description |
|---|---|---|---|---|
| `GET` | `/checkin/qr/:cafeCode/:branchCode` | Public | N/A | Resolve public cafe/branch QR metadata, loyalty program status, and check-in config. |
| `POST` | `/checkin/challenges` | Customer Cookie | Required | Create short-lived Visit Challenge bound to customer session and branch. |
| `POST` | `/checkin/gps` | Customer Cookie | Required | Verify GPS coordinates server-side and atomically record visit + award points. |
| `POST` | `/checkin/fallback/qr` | Customer Cookie | Required | Generate temporary single-use customer fallback QR code (`fb_...`). |
| `GET` | `/checkin/fallback/status/:challengeId` | Customer Cookie | N/A | Poll whether a cashier has issued a Visit Pass for the active challenge. |
| `POST` | `/checkin/fallback/issue-pass` | Staff JWT + `X-Tenant-Id` | Required if cookie | Authorized cashier confirms visit and issues single-use Visit Pass (`vp_...`). |
| `POST` | `/checkin/fallback/redeem` | Customer Cookie | Required | Atomically redeem session-bound Visit Pass to record visit + award points. |

---

## 3. Privacy, Security & Limitations

### Location Data Retention Policy
- Location is requested **only** during active user-initiated check-in; background location tracking is never requested or performed.
- **Zero raw customer coordinate persistence:** Submitted `latitude` and `longitude` are evaluated in-memory by `validateGpsReading` and immediately discarded.
- Audit logs and visit events store only coarse distance buckets (`0-25m`, `26-50m`, `51-100m`, `>1000m`) and verification outcome codes (`OUTSIDE_RADIUS`, `POOR_ACCURACY`, etc.).

### Anonymous Account Recovery Limitation
- Because anonymous accounts intentionally collect **only** a display name (no email, phone number, OTP, or password), clearing browser cookies, using private/incognito browsing, or switching devices permanently severs access to the anonymous session.
- There is no self-service recovery for lost anonymous sessions. Customers are informed of this directly on the registration screen.

### Cookie, CSRF, CORS & Rate Limiting
- `cl_cust_session`: `HttpOnly`, `Secure` (in `NODE_ENV=production`), `SameSite=Lax`, `Path=/`. Never stored in `localStorage`.
- `cl_csrf`: Double-submit CSRF cookie verified via `timingSafeEqual` against `X-CSRF-Token` header on all state-changing cookie-authenticated requests.
- `CORS_ORIGIN`: Strict explicit origin allowlist with `credentials: true`.
- PostgreSQL-backed `PostgresThrottlerStorage` rate limits anonymous registration, pre-session creation, token rotation, challenge creation, and GPS check-in.

---

## 4. Deployment Configuration (Environment Variables)

```env
# Check-in & GPS Verification Defaults (also overridable per branch in DB)
CHECKIN_ALLOWED_RADIUS_METERS=50
CHECKIN_MAX_ACCURACY_METERS=50
CHECKIN_MAX_LOCATION_AGE_SECONDS=15
CHECKIN_CHALLENGE_TTL_SECONDS=120
VISIT_COOLDOWN_MINUTES=30

# Cashier Fallback Limits & Pass TTL (60-120s)
VISIT_PASS_TTL_SECONDS=90
CASHIER_PASS_MAX_PER_HOUR=30
CASHIER_PASS_MAX_PER_DAY=150
CASHIER_PASS_ANOMALY_THRESHOLD_PER_HOUR=15

# Anonymous Customer Session Lifetimes
CUSTOMER_SESSION_TTL_DAYS=30
CUSTOMER_PRE_SESSION_TTL_HOURS=24

# Rate Limiting
THROTTLE_CUSTOMER_REGISTER_LIMIT=10
THROTTLE_CUSTOMER_PRESESSION_LIMIT=30
THROTTLE_CUSTOMER_ROTATE_LIMIT=30
THROTTLE_CHECKIN_CHALLENGE_LIMIT=30
THROTTLE_CHECKIN_GPS_LIMIT=20
```
