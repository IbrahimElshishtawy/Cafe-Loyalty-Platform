import { SetMetadata } from '@nestjs/common';
import { PlatformRole, TenantRole } from '@prisma/client';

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

export const PERMISSIONS_KEY = 'requiredPermissions';

export const RequirePermissions = (...permissions: Permission[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);

const ALL_PERMISSIONS = new Set<Permission>(Object.values(Permission));

const OWNER_PERMISSIONS = new Set<Permission>([
  Permission.OWNER_DASHBOARD_READ,
  Permission.OWNER_ANALYTICS_READ,
  Permission.OWNER_BRANCHES_READ,
  Permission.OWNER_ACTIVITY_READ,
  Permission.MANAGER_DASHBOARD_READ,
  Permission.MANAGER_ANALYTICS_READ,
  Permission.MANAGER_ACTIVITY_READ,
]);

const MANAGER_PERMISSIONS = new Set<Permission>([
  Permission.MANAGER_DASHBOARD_READ,
  Permission.MANAGER_ANALYTICS_READ,
  Permission.MANAGER_ACTIVITY_READ,
]);

const EMPTY_PERMISSIONS = new Set<Permission>();

export function resolveRolePermissions(
  platformRole: PlatformRole | undefined,
  tenantRole: TenantRole | 'SUPER_ADMIN' | undefined,
): ReadonlySet<Permission> {
  if (platformRole === PlatformRole.SUPER_ADMIN || tenantRole === 'SUPER_ADMIN') {
    return ALL_PERMISSIONS;
  }

  if (tenantRole === TenantRole.OWNER) {
    return OWNER_PERMISSIONS;
  }

  if (tenantRole === TenantRole.MANAGER) {
    return MANAGER_PERMISSIONS;
  }

  return EMPTY_PERMISSIONS;
}
