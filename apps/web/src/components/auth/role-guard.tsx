'use client';

import React, { useEffect, useMemo } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { LoadingSkeleton } from '@/components/ui/primitives';
import {
  getDefaultRouteForUser,
  hasAllPermissions,
  hasAnyPermission,
  isActiveMembership,
  isPathAuthorizedForUser,
  isPlatformAdmin,
  Permission,
} from '@/lib/permissions';
import { useAuth } from '@/providers/auth-provider';
import type { PlatformRole, TenantRole } from '@/types/api';

export interface RoleGuardProps {
  children: React.ReactNode;
  allowedPlatformRoles?: readonly PlatformRole[];
  allowedTenantRoles?: readonly TenantRole[];
  requiredPermissions?: readonly Permission[];
  /** When true (default), all `requiredPermissions` must be held. When false, any one suffices. */
  requireAllPermissions?: boolean;
  /** Whether `SUPER_ADMIN` automatically satisfies tenant-role checks (mirrors backend `RolesGuard`). */
  allowSuperAdmin?: boolean;
  /** Also check route-level path authorization via `isPathAuthorizedForUser`. */
  enforcePathRules?: boolean;
  /** Optional explicit redirect destination when authenticated but unauthorized. */
  unauthorizedRedirect?: string;
}

export function RoleGuard({
  children,
  allowedPlatformRoles,
  allowedTenantRoles,
  requiredPermissions,
  requireAllPermissions = true,
  allowSuperAdmin = true,
  enforcePathRules = false,
  unauthorizedRedirect,
}: RoleGuardProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, activeTenant, loading, sessionExpired } = useAuth();

  const authorized = useMemo(() => {
    if (!user) return false;

    const superAdmin = isPlatformAdmin(user);

    if (allowedPlatformRoles && allowedPlatformRoles.length > 0) {
      if (!allowedPlatformRoles.includes(user.platformRole)) {
        return false;
      }
    }

    if (allowedTenantRoles && allowedTenantRoles.length > 0) {
      if (!(allowSuperAdmin && superAdmin)) {
        if (!isActiveMembership(activeTenant)) {
          return false;
        }
        if (!allowedTenantRoles.includes(activeTenant.role)) {
          return false;
        }
      }
    }

    if (requiredPermissions && requiredPermissions.length > 0) {
      const ok = requireAllPermissions
        ? hasAllPermissions(user, activeTenant, requiredPermissions)
        : hasAnyPermission(user, activeTenant, requiredPermissions);
      if (!ok) {
        return false;
      }
    }

    if (enforcePathRules && pathname) {
      if (!isPathAuthorizedForUser(pathname, user, activeTenant)) {
        return false;
      }
    }

    return true;
  }, [
    user,
    activeTenant,
    allowedPlatformRoles,
    allowedTenantRoles,
    requiredPermissions,
    requireAllPermissions,
    allowSuperAdmin,
    enforcePathRules,
    pathname,
  ]);

  useEffect(() => {
    if (loading) return;

    if (!user) {
      // Do not overwrite AuthProvider's `/login?reason=expired` redirect when session expired.
      if (sessionExpired) {
        return;
      }
      const nextParam =
        pathname && pathname !== '/login'
          ? `?next=${encodeURIComponent(pathname)}`
          : '';
      router.replace(`/login${nextParam}`);
      return;
    }

    if (!authorized) {
      const fallback =
        unauthorizedRedirect ?? getDefaultRouteForUser(user, activeTenant);
      // Prevent redirect loops if fallback equals current path
      const target = fallback === pathname ? '/unauthorized' : fallback;
      if (target !== pathname) {
        router.replace(target);
      }
    }
  }, [loading, user, sessionExpired, authorized, unauthorizedRedirect, activeTenant, pathname, router]);

  if (loading || !user || !authorized) {
    return (
      <div
        className="mx-auto max-w-4xl p-8"
        data-testid="role-guard-loading"
        aria-busy="true"
      >
        <LoadingSkeleton rows={5} />
      </div>
    );
  }

  return <>{children}</>;
}
