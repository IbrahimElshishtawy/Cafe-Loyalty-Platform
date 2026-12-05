import type {
  PlatformRole,
  TenantMembershipSummary,
  TenantRole,
  UserProfile,
} from '@/types/api';

/**
 * Exact frontend mirror of `apps/api/src/common/authorization/permissions.ts`.
 *
 * IMPORTANT:
 * - Frontend permissions are strictly for UI visibility and navigation.
 * - Backend guards (`JwtAuthGuard`, `TenantIsolationGuard`, `RolesGuard`,
 *   `PermissionsGuard`, `AuthorizationPolicyService`) remain authoritative.
 * - Do NOT invent permissions or grant additional permissions here.
 */
export enum Permission {
  // Platform Admin
  PLATFORM_TENANTS_READ = 'PLATFORM_TENANTS_READ',
  PLATFORM_TENANTS_MANAGE = 'PLATFORM_TENANTS_MANAGE',
  PLATFORM_CAFES_READ = 'PLATFORM_CAFES_READ',
  PLATFORM_CAFES_MANAGE = 'PLATFORM_CAFES_MANAGE',
  PLATFORM_BRANCHES_READ = 'PLATFORM_BRANCHES_READ',
  PLATFORM_BRANCHES_MANAGE = 'PLATFORM_BRANCHES_MANAGE',
  PLATFORM_AUDIT_READ = 'PLATFORM_AUDIT_READ',

  // Cafe Owner Dashboard
  OWNER_DASHBOARD_READ = 'OWNER_DASHBOARD_READ',
  OWNER_ANALYTICS_READ = 'OWNER_ANALYTICS_READ',
  OWNER_BRANCHES_READ = 'OWNER_BRANCHES_READ',
  OWNER_ACTIVITY_READ = 'OWNER_ACTIVITY_READ',

  // Cafe Manager Dashboard
  MANAGER_DASHBOARD_READ = 'MANAGER_DASHBOARD_READ',
  MANAGER_ANALYTICS_READ = 'MANAGER_ANALYTICS_READ',
  MANAGER_ACTIVITY_READ = 'MANAGER_ACTIVITY_READ',
}

export const ACTIVE_TENANT_STATUSES = new Set<string>(['ACTIVE', 'TRIAL']);

const ALL_PERMISSIONS: ReadonlySet<Permission> = new Set<Permission>(
  Object.values(Permission),
);

const OWNER_PERMISSIONS: ReadonlySet<Permission> = new Set<Permission>([
  Permission.OWNER_DASHBOARD_READ,
  Permission.OWNER_ANALYTICS_READ,
  Permission.OWNER_BRANCHES_READ,
  Permission.OWNER_ACTIVITY_READ,
  Permission.MANAGER_DASHBOARD_READ,
  Permission.MANAGER_ANALYTICS_READ,
  Permission.MANAGER_ACTIVITY_READ,
]);

const MANAGER_PERMISSIONS: ReadonlySet<Permission> = new Set<Permission>([
  Permission.MANAGER_DASHBOARD_READ,
  Permission.MANAGER_ANALYTICS_READ,
  Permission.MANAGER_ACTIVITY_READ,
]);

const EMPTY_PERMISSIONS: ReadonlySet<Permission> = new Set<Permission>();

export type EffectiveRole =
  | 'SUPER_ADMIN'
  | 'OWNER'
  | 'MANAGER'
  | 'BRANCH_MANAGER'
  | 'CASHIER'
  | 'USER';

/**
 * Exact mirror of backend `resolveRolePermissions(platformRole, tenantRole)`.
 */
export function resolveRolePermissions(
  platformRole: PlatformRole | undefined,
  tenantRole: TenantRole | 'SUPER_ADMIN' | undefined,
): ReadonlySet<Permission> {
  if (platformRole === 'SUPER_ADMIN' || tenantRole === 'SUPER_ADMIN') {
    return ALL_PERMISSIONS;
  }

  if (tenantRole === 'OWNER') {
    return OWNER_PERMISSIONS;
  }

  if (tenantRole === 'MANAGER') {
    return MANAGER_PERMISSIONS;
  }

  return EMPTY_PERMISSIONS;
}

/**
 * A membership is only selectable/usable when the membership itself is ACTIVE
 * and its parent tenant is ACTIVE or TRIAL (never SUSPENDED, CANCELLED, etc.).
 */
export function isActiveMembership(
  membership: TenantMembershipSummary | null | undefined,
): membership is TenantMembershipSummary {
  if (!membership) return false;
  return (
    membership.status === 'ACTIVE' &&
    Boolean(membership.tenant) &&
    ACTIVE_TENANT_STATUSES.has(membership.tenant.status)
  );
}

export function getActiveMemberships(
  memberships: TenantMembershipSummary[] | null | undefined,
): TenantMembershipSummary[] {
  if (!memberships) return [];
  return memberships.filter(isActiveMembership);
}

export function isPlatformAdmin(
  user: Pick<UserProfile, 'platformRole'> | null | undefined,
): boolean {
  return user?.platformRole === 'SUPER_ADMIN';
}

export function isOwner(
  user: Pick<UserProfile, 'platformRole'> | null | undefined,
  activeTenant: TenantMembershipSummary | null | undefined,
): boolean {
  if (!user) return false;
  return isActiveMembership(activeTenant) && activeTenant.role === 'OWNER';
}

export function isManager(
  user: Pick<UserProfile, 'platformRole'> | null | undefined,
  activeTenant: TenantMembershipSummary | null | undefined,
): boolean {
  if (!user) return false;
  return isActiveMembership(activeTenant) && activeTenant.role === 'MANAGER';
}

export function isBranchLockedManager(
  user: Pick<UserProfile, 'platformRole'> | null | undefined,
  activeTenant: TenantMembershipSummary | null | undefined,
): boolean {
  return isManager(user, activeTenant) && Boolean(activeTenant?.branchId);
}

export function isTenantWideManager(
  user: Pick<UserProfile, 'platformRole'> | null | undefined,
  activeTenant: TenantMembershipSummary | null | undefined,
): boolean {
  return isManager(user, activeTenant) && !activeTenant?.branchId;
}

export function isCashier(
  user: Pick<UserProfile, 'platformRole'> | null | undefined,
  activeTenant: TenantMembershipSummary | null | undefined,
): boolean {
  if (!user) return false;
  return isActiveMembership(activeTenant) && activeTenant.role === 'CASHIER';
}

function getEffectiveTenantRole(
  activeTenant: TenantMembershipSummary | null | undefined,
): TenantRole | undefined {
  return isActiveMembership(activeTenant) ? activeTenant.role : undefined;
}

export function getUserPermissions(
  user: Pick<UserProfile, 'platformRole'> | null | undefined,
  activeTenant: TenantMembershipSummary | null | undefined,
): ReadonlySet<Permission> {
  if (!user) return EMPTY_PERMISSIONS;
  return resolveRolePermissions(
    user.platformRole,
    getEffectiveTenantRole(activeTenant),
  );
}

export function hasPermission(
  user: Pick<UserProfile, 'platformRole'> | null | undefined,
  activeTenant: TenantMembershipSummary | null | undefined,
  permission: Permission,
): boolean {
  return getUserPermissions(user, activeTenant).has(permission);
}

export function hasAnyPermission(
  user: Pick<UserProfile, 'platformRole'> | null | undefined,
  activeTenant: TenantMembershipSummary | null | undefined,
  permissions: readonly Permission[],
): boolean {
  if (permissions.length === 0) return true;
  const granted = getUserPermissions(user, activeTenant);
  return permissions.some((p) => granted.has(p));
}

export function hasAllPermissions(
  user: Pick<UserProfile, 'platformRole'> | null | undefined,
  activeTenant: TenantMembershipSummary | null | undefined,
  permissions: readonly Permission[],
): boolean {
  if (permissions.length === 0) return true;
  const granted = getUserPermissions(user, activeTenant);
  return permissions.every((p) => granted.has(p));
}

export function getEffectiveRole(
  user: Pick<UserProfile, 'platformRole'> | null | undefined,
  activeTenant: TenantMembershipSummary | null | undefined,
): EffectiveRole {
  if (isPlatformAdmin(user)) return 'SUPER_ADMIN';
  if (isOwner(user, activeTenant)) return 'OWNER';
  if (isBranchLockedManager(user, activeTenant)) return 'BRANCH_MANAGER';
  if (isManager(user, activeTenant)) return 'MANAGER';
  if (isCashier(user, activeTenant)) return 'CASHIER';
  return 'USER';
}

/**
 * Deterministic post-login / default destination for each role.
 */
export function getDefaultRouteForUser(
  user: Pick<UserProfile, 'platformRole' | 'tenantMemberships'> | null | undefined,
  activeTenant?: TenantMembershipSummary | null,
): string {
  if (!user) return '/login';
  if (isPlatformAdmin(user)) return '/admin';

  const resolvedTenant =
    activeTenant !== undefined
      ? isActiveMembership(activeTenant)
        ? activeTenant
        : null
      : getActiveMemberships(user.tenantMemberships)[0] ?? null;

  if (!resolvedTenant) return '/unauthorized';

  switch (resolvedTenant.role) {
    case 'OWNER':
      return '/dashboard';
    case 'MANAGER':
      return '/manager';
    case 'CASHIER':
      return '/dashboard/purchases';
    default:
      return '/unauthorized';
  }
}

/**
 * Operational `/dashboard/*` sub-routes accessible to staff roles (`CASHIER` & `MANAGER`).
 *
 * NOTE:
 * - `/dashboard/branches` (exact) is the operational branch management route accessible to
 *   both `OWNER` and `MANAGER`.
 * - `/dashboard/branches/:branchId` is the Owner-only branch performance detail route
 *   backed by `GET /dashboard/branches/:branchId` and is explicitly DENIED to `MANAGER`.
 * - `/dashboard/cafes` (exact) is accessible to `OWNER` and `MANAGER` (with tenant-wide vs.
 *   branch-locked edit restrictions enforced by backend and UI).
 */
const CASHIER_ALLOWED_PREFIXES = [
  '/dashboard/purchases',
  '/dashboard/customers',
  '/dashboard/loyalty',
  '/dashboard/qr',
];

const MANAGER_ALLOWED_DASHBOARD_PREFIXES = [
  '/dashboard/purchases',
  '/dashboard/customers',
  '/dashboard/loyalty',
  '/dashboard/qr',
];

const MANAGER_ALLOWED_DASHBOARD_EXACT_PATHS = [
  '/dashboard/cafes',
  '/dashboard/branches',
];

/**
 * Checks whether a sanitized internal path is authorized for the given user & active tenant.
 * Used for deep-link preservation and route guard evaluation.
 */
export function isPathAuthorizedForUser(
  pathname: string,
  user: Pick<UserProfile, 'platformRole' | 'tenantMemberships'> | null | undefined,
  activeTenant: TenantMembershipSummary | null | undefined,
): boolean {
  if (!user) return false;
  // Normalize query string, hash, and trailing slash
  const stripped = pathname.split('?')[0].split('#')[0];
  const cleanPath =
    stripped.length > 1 && stripped.endsWith('/')
      ? stripped.slice(0, -1)
      : stripped;

  if (cleanPath === '/admin' || cleanPath.startsWith('/admin/')) {
    return isPlatformAdmin(user);
  }

  if (cleanPath === '/manager' || cleanPath.startsWith('/manager/')) {
    if (isPlatformAdmin(user)) return true;
    return hasPermission(user, activeTenant, Permission.MANAGER_DASHBOARD_READ);
  }

  if (cleanPath === '/dashboard' || cleanPath.startsWith('/dashboard/')) {
    if (isPlatformAdmin(user)) return true;
    if (isOwner(user, activeTenant)) return true;
    if (isManager(user, activeTenant)) {
      if (MANAGER_ALLOWED_DASHBOARD_EXACT_PATHS.includes(cleanPath)) {
        return true;
      }
      return MANAGER_ALLOWED_DASHBOARD_PREFIXES.some(
        (prefix) => cleanPath === prefix || cleanPath.startsWith(`${prefix}/`),
      );
    }
    if (isCashier(user, activeTenant)) {
      return CASHIER_ALLOWED_PREFIXES.some(
        (prefix) => cleanPath === prefix || cleanPath.startsWith(`${prefix}/`),
      );
    }
    return false;
  }

  return false;
}

/**
 * Sanitizes a `next` / redirect query parameter so only safe internal paths are accepted.
 */
export function sanitizeRedirectPath(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
    return null;
  }
  if (
    trimmed === '/login' ||
    trimmed.startsWith('/login?') ||
    trimmed === '/register' ||
    trimmed.startsWith('/register?') ||
    trimmed === '/unauthorized' ||
    trimmed.startsWith('/unauthorized?')
  ) {
    return null;
  }
  return trimmed;
}
