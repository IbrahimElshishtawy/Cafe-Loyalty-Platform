# Cafe Loyalty Platform — Phase 5 Permission Matrix

## 1. Role Definitions (Authoritative Prisma Schema Roles)

| Role | Schema Representation | Scope |
|---|---|---|
| **Platform Admin** | `User.platformRole = PlatformRole.SUPER_ADMIN` | Platform-wide (all tenants, cafes, branches, audit logs) |
| **Cafe Owner** | `TenantMember.role = TenantRole.OWNER` (`branchId = null`) | All cafes and branches belonging to their active `Tenant` |
| **Tenant-Wide Manager** | `TenantMember.role = TenantRole.MANAGER` (`branchId = null`) | All cafes and branches belonging to their active `Tenant` (operational management only; no tenant ownership or owner-only dashboard) |
| **Branch Manager** | `TenantMember.role = TenantRole.MANAGER` (`branchId = <UUID>`) | Strictly restricted to their assigned `branchId` (and read-only parent cafe metadata) |
| **Cashier** | `TenantMember.role = TenantRole.CASHIER` (`branchId = <UUID>`) | Strictly restricted to POS/operational actions at their assigned `branchId` |
| **Customer** | `User.platformRole = PlatformRole.USER` (no `TenantMember`) | Own memberships, visits, points, rewards, and QR only |

---

## 2. Capability & Endpoint Permission Matrix

| Capability | Permission Code | Platform Admin | Cafe Owner | Tenant-Wide Manager | Branch Manager | Cashier | Customer |
|---|---|---|---|---|---|---|---|
| List / search / view all tenants | `PLATFORM_TENANTS_READ` | Yes | No | No | No | No | No |
| Create / update / suspend / activate tenants | `PLATFORM_TENANTS_MANAGE` | Yes | No | No | No | No | No |
| List / search / view all cafes across tenants | `PLATFORM_CAFES_READ` | Yes | No | No | No | No | No |
| Update / suspend / activate any cafe | `PLATFORM_CAFES_MANAGE` | Yes | No | No | No | No | No |
| List / view all branches across platform | `PLATFORM_BRANCHES_READ` | Yes | No | No | No | No | No |
| Activate / deactivate any branch | `PLATFORM_BRANCHES_MANAGE` | Yes | No | No | No | No | No |
| View platform-wide audit logs | `PLATFORM_AUDIT_READ` | Yes | No | No | No | No | No |
| Manage owned cafes (create/update) | `TENANT_CAFES_MANAGE` | Yes* | Yes | Update only | No | No | No |
| Manage tenant staff & branch assignments | `TENANT_STAFF_MANAGE` | Yes* | Yes | Cashiers/Managers | Own-branch Cashiers only | No | No |
| View Owner overview dashboard (`/dashboard/overview`) | `OWNER_DASHBOARD_READ` | Yes* | Yes | No | No | No | No |
| View Owner analytics (`/dashboard/analytics`) | `OWNER_ANALYTICS_READ` | Yes* | Yes | No | No | No | No |
| View Owner branch comparison (`/dashboard/branches`) | `OWNER_BRANCHES_READ` | Yes* | Yes | No | No | No | No |
| View Owner tenant activity (`/dashboard/activity`) | `OWNER_ACTIVITY_READ` | Yes* | Yes | No | No | No | No |
| View Manager branch dashboard (`/manager/dashboard`) | `MANAGER_DASHBOARD_READ` | Yes* | Yes | Yes (tenant branches) | Assigned branch only | No | No |
| View Manager branch analytics (`/manager/analytics`) | `MANAGER_ANALYTICS_READ` | Yes* | Yes | Yes (tenant branches) | Assigned branch only | No | No |
| View Manager branch activity (`/manager/activity`) | `MANAGER_ACTIVITY_READ` | Yes* | Yes | Yes (tenant branches) | Assigned branch only | No | No |
| Operational POS (confirm visit, create purchase, redeem reward) | Existing operational routes | Yes* | Yes | Yes | Assigned branch only | Assigned branch only | No |
| Refund purchase | Existing operational route | Yes* | Yes | Yes | Assigned branch only | No | No |

*\*Platform Admin accessing tenant-scoped endpoints must explicitly supply a valid `X-Tenant-Id` header matching an active tenant.*

---

## 3. Enforcement Rules

1. **Deny by Default:** Every route requires valid JWT authentication (`JwtAuthGuard` global) unless explicitly decorated with `@Public()`.
2. **Centralized Permission Checks:** Phase 5 endpoints enforce capabilities via `@RequirePermissions(...)` + `PermissionsGuard` backed by `AuthorizationPolicyService`, alongside `TenantIsolationGuard` and `RolesGuard`.
3. **Server-Side Scope Validation:**
   - `tenantId` is always derived from `TenantIsolationGuard` after verifying `TenantMember` status and `Tenant.status IN (ACTIVE, TRIAL)`.
   - `cafeId` query/path parameters are verified to belong to `tenantId` before any aggregation or read.
   - `branchId` query/path parameters are verified to belong to `tenantId` (and `cafeId` when provided), and for branch-assigned `MANAGER`s must strictly equal `req.staffBranchId` (mismatch returns `403 Forbidden`).
4. **No Horizontal or Vertical Escalation:**
   - Ordinary users (`PlatformRole.USER`), including `OWNER`, receive `403 Forbidden` on `/api/v1/platform-admin/*`.
   - `MANAGER` and `CASHIER` receive `403 Forbidden` on `/api/v1/dashboard/*`.
   - `CASHIER` receives `403 Forbidden` on `/api/v1/manager/*`.
   - `Branch Manager` receives `403 Forbidden` when requesting another branch's ID on `/api/v1/manager/*`.
   - Branch update operations never allow modifying `tenantId` or `cafeId`.
5. **No Admin Impersonation:** Impersonation is not implemented and is explicitly out of scope.
