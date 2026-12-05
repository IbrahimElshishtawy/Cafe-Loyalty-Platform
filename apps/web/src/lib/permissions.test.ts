import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  getActiveMemberships,
  getDefaultRouteForUser,
  getEffectiveRole,
  hasAllPermissions,
  hasAnyPermission,
  hasPermission,
  isBranchLockedManager,
  isCashier,
  isManager,
  isOwner,
  isPathAuthorizedForUser,
  isPlatformAdmin,
  isTenantWideManager,
  Permission,
  resolveRolePermissions,
  sanitizeRedirectPath,
} from './permissions';
import { getDashboardNavForUser } from '@/config/navigation';
import type { TenantMembershipSummary, UserProfile } from '@/types/api';

const makeMembership = (
  overrides: Partial<TenantMembershipSummary> = {},
): TenantMembershipSummary => ({
  tenantId: 'tenant-1',
  role: 'OWNER',
  status: 'ACTIVE',
  branchId: null,
  tenant: {
    id: 'tenant-1',
    name: 'Test Cafe Group',
    slug: 'test-cafe',
    status: 'ACTIVE',
  },
  ...overrides,
});

const makeUser = (overrides: Partial<UserProfile> = {}): UserProfile => ({
  id: 'user-1',
  fullName: 'Test User',
  email: 'test@example.com',
  phone: null,
  platformRole: 'USER',
  status: 'ACTIVE',
  tenantMemberships: [],
  ...overrides,
});

describe('Permission Matrix Parity with Backend', () => {
  it('mirrors every Permission enum value from apps/api/src/common/authorization/permissions.ts', () => {
    const backendPath = path.resolve(
      __dirname,
      '../../../api/src/common/authorization/permissions.ts',
    );
    const source = fs.readFileSync(backendPath, 'utf-8');

    const enumBlockMatch = source.match(/export enum Permission\s*\{([\s\S]*?)\}/);
    expect(enumBlockMatch).not.toBeNull();

    const backendEntries = Array.from(
      enumBlockMatch![1].matchAll(/([A-Z0-9_]+)\s*=\s*'([A-Z0-9_]+)'/g),
    ).map((m) => [m[1], m[2]]);

    expect(backendEntries.length).toBeGreaterThan(0);

    const frontendEntries = Object.entries(Permission);
    expect(frontendEntries).toEqual(backendEntries);

    // Verify OWNER_PERMISSIONS and MANAGER_PERMISSIONS sets match backend source
    const extractSet = (constName: string) => {
      const match = source.match(
        new RegExp(`const ${constName} = new Set<Permission>\\(\\[([\\s\\S]*?)\\]\\)`),
      );
      expect(match).not.toBeNull();
      return Array.from(match![1].matchAll(/Permission\.([A-Z0-9_]+)/g)).map(
        (m) => m[1],
      );
    };

    const backendOwnerPerms = extractSet('OWNER_PERMISSIONS').sort();
    const backendManagerPerms = extractSet('MANAGER_PERMISSIONS').sort();

    expect(Array.from(resolveRolePermissions('USER', 'OWNER')).sort()).toEqual(
      backendOwnerPerms,
    );
    expect(Array.from(resolveRolePermissions('USER', 'MANAGER')).sort()).toEqual(
      backendManagerPerms,
    );
    expect(
      Array.from(resolveRolePermissions('SUPER_ADMIN', undefined)).sort(),
    ).toEqual(Object.values(Permission).sort());
    expect(Array.from(resolveRolePermissions('USER', 'CASHIER'))).toEqual([]);
    expect(Array.from(resolveRolePermissions('USER', undefined))).toEqual([]);
  });

  it('does not infer staff privileges from tenantId alone or inactive memberships', () => {
    const user = makeUser();
    const suspendedTenant = makeMembership({
      role: 'OWNER',
      tenant: { id: 't2', name: 'Suspended', slug: 'susp', status: 'SUSPENDED' },
    });
    const inactiveMember = makeMembership({
      role: 'OWNER',
      status: 'INACTIVE',
    });

    expect(isOwner(user, suspendedTenant)).toBe(false);
    expect(isOwner(user, inactiveMember)).toBe(false);
    expect(
      hasPermission(user, suspendedTenant, Permission.OWNER_DASHBOARD_READ),
    ).toBe(false);
    expect(
      hasPermission(user, inactiveMember, Permission.OWNER_DASHBOARD_READ),
    ).toBe(false);
    expect(hasPermission(user, null, Permission.OWNER_DASHBOARD_READ)).toBe(false);
  });

  it('supports hasAnyPermission, hasAllPermissions, and role helpers accurately', () => {
    const admin = makeUser({ platformRole: 'SUPER_ADMIN' });
    const user = makeUser();
    const ownerTenant = makeMembership({ role: 'OWNER' });
    const tenantManager = makeMembership({ role: 'MANAGER', branchId: null });
    const branchManager = makeMembership({ role: 'MANAGER', branchId: 'branch-42' });
    const cashier = makeMembership({ role: 'CASHIER', branchId: 'branch-42' });

    expect(isPlatformAdmin(admin)).toBe(true);
    expect(isPlatformAdmin(user)).toBe(false);

    expect(isOwner(user, ownerTenant)).toBe(true);
    expect(isManager(user, tenantManager)).toBe(true);
    expect(isTenantWideManager(user, tenantManager)).toBe(true);
    expect(isBranchLockedManager(user, tenantManager)).toBe(false);

    expect(isManager(user, branchManager)).toBe(true);
    expect(isBranchLockedManager(user, branchManager)).toBe(true);
    expect(isTenantWideManager(user, branchManager)).toBe(false);

    expect(isCashier(user, cashier)).toBe(true);
    expect(getEffectiveRole(user, branchManager)).toBe('BRANCH_MANAGER');

    expect(
      hasAllPermissions(user, ownerTenant, [
        Permission.OWNER_DASHBOARD_READ,
        Permission.MANAGER_DASHBOARD_READ,
      ]),
    ).toBe(true);
    expect(
      hasAnyPermission(user, tenantManager, [
        Permission.OWNER_DASHBOARD_READ,
        Permission.MANAGER_ANALYTICS_READ,
      ]),
    ).toBe(true);
    expect(
      hasAllPermissions(user, tenantManager, [
        Permission.OWNER_DASHBOARD_READ,
        Permission.MANAGER_ANALYTICS_READ,
      ]),
    ).toBe(false);
    expect(
      hasAnyPermission(user, cashier, [Permission.MANAGER_DASHBOARD_READ]),
    ).toBe(false);
  });
});

describe('Inactive Membership Filtering & Role-Based Redirects (All 6 Scenarios)', () => {
  it('filters out suspended, cancelled, and inactive memberships while keeping ACTIVE and TRIAL', () => {
    const memberships: TenantMembershipSummary[] = [
      makeMembership({
        tenantId: 't-suspended',
        tenant: { id: 't-suspended', name: 'S', slug: 's', status: 'SUSPENDED' },
      }),
      makeMembership({
        tenantId: 't-cancelled',
        tenant: { id: 't-cancelled', name: 'C', slug: 'c', status: 'CANCELLED' },
      }),
      makeMembership({
        tenantId: 't-inactive-member',
        status: 'SUSPENDED',
        tenant: { id: 't-inactive-member', name: 'IM', slug: 'im', status: 'ACTIVE' },
      }),
      makeMembership({
        tenantId: 't-trial',
        tenant: { id: 't-trial', name: 'Trial', slug: 'trial', status: 'TRIAL' },
      }),
      makeMembership({
        tenantId: 't-active',
        tenant: { id: 't-active', name: 'Active', slug: 'active', status: 'ACTIVE' },
      }),
    ];

    const filtered = getActiveMemberships(memberships);
    expect(filtered.map((m) => m.tenantId)).toEqual(['t-trial', 't-active']);
  });

  it('computes exact post-login destinations for all 6 role scenarios', () => {
    // 1. SUPER_ADMIN
    expect(getDefaultRouteForUser(makeUser({ platformRole: 'SUPER_ADMIN' }), null)).toBe(
      '/admin',
    );
    // 2. OWNER
    expect(getDefaultRouteForUser(makeUser(), makeMembership({ role: 'OWNER' }))).toBe(
      '/dashboard',
    );
    // 3. Tenant-wide MANAGER
    expect(
      getDefaultRouteForUser(
        makeUser(),
        makeMembership({ role: 'MANAGER', branchId: null }),
      ),
    ).toBe('/manager');
    // 4. Branch-assigned MANAGER
    expect(
      getDefaultRouteForUser(
        makeUser(),
        makeMembership({ role: 'MANAGER', branchId: 'branch-1' }),
      ),
    ).toBe('/manager');
    // 5. CASHIER
    expect(
      getDefaultRouteForUser(
        makeUser(),
        makeMembership({ role: 'CASHIER', branchId: 'branch-1' }),
      ),
    ).toBe('/dashboard/purchases');
    // 6. Plain USER (or only suspended memberships)
    expect(getDefaultRouteForUser(makeUser(), null)).toBe('/unauthorized');
    expect(
      getDefaultRouteForUser(
        makeUser({
          tenantMemberships: [
            makeMembership({
              tenant: { id: 't-s', name: 'S', slug: 's', status: 'SUSPENDED' },
            }),
          ],
        }),
      ),
    ).toBe('/unauthorized');
  });

  it('validates path authorization and sanitizes redirect query parameters', () => {
    const user = makeUser();
    const cashier = makeMembership({ role: 'CASHIER', branchId: 'b1' });
    const manager = makeMembership({ role: 'MANAGER', branchId: 'b1' });

    expect(isPathAuthorizedForUser('/dashboard/purchases', user, cashier)).toBe(true);
    expect(isPathAuthorizedForUser('/dashboard', user, cashier)).toBe(false);
    expect(isPathAuthorizedForUser('/manager', user, cashier)).toBe(false);
    expect(isPathAuthorizedForUser('/admin', user, cashier)).toBe(false);

    expect(isPathAuthorizedForUser('/manager/analytics', user, manager)).toBe(true);
    expect(isPathAuthorizedForUser('/dashboard', user, manager)).toBe(false);
    expect(isPathAuthorizedForUser('/dashboard/purchases', user, manager)).toBe(true);

    expect(sanitizeRedirectPath('/dashboard/branches')).toBe('/dashboard/branches');
    expect(sanitizeRedirectPath('//evil.com')).toBeNull();
    expect(sanitizeRedirectPath('https://evil.com')).toBeNull();
    expect(sanitizeRedirectPath('/login?reason=expired')).toBeNull();
    expect(sanitizeRedirectPath('/unauthorized')).toBeNull();
  });

  it('enforces Phase 6.2 Owner vs Manager vs Cashier route and navigation boundaries', () => {
    const user = makeUser();
    const admin = makeUser({ platformRole: 'SUPER_ADMIN' });
    const owner = makeMembership({ role: 'OWNER' });
    const tenantManager = makeMembership({ role: 'MANAGER', branchId: null });
    const branchManager = makeMembership({ role: 'MANAGER', branchId: 'branch-1' });
    const cashier = makeMembership({ role: 'CASHIER', branchId: 'branch-1' });

    const branchDetailPath =
      '/dashboard/branches/33333333-3333-4333-8333-333333333333';

    // OWNER & SUPER_ADMIN can access all Owner dashboard routes
    for (const [actor, membership] of [
      [user, owner],
      [admin, null],
    ] as const) {
      expect(isPathAuthorizedForUser('/dashboard', actor, membership)).toBe(true);
      expect(isPathAuthorizedForUser('/dashboard/analytics', actor, membership)).toBe(true);
      expect(isPathAuthorizedForUser('/dashboard/cafes', actor, membership)).toBe(true);
      expect(isPathAuthorizedForUser('/dashboard/branches', actor, membership)).toBe(true);
      expect(isPathAuthorizedForUser(branchDetailPath, actor, membership)).toBe(true);
      expect(isPathAuthorizedForUser('/dashboard/activity', actor, membership)).toBe(true);
    }

    // MANAGER (both tenant-wide and branch-locked): operational cafes/branches only, NEVER Owner analytics/detail
    for (const membership of [tenantManager, branchManager]) {
      expect(isPathAuthorizedForUser('/dashboard/cafes', user, membership)).toBe(true);
      expect(isPathAuthorizedForUser('/dashboard/branches', user, membership)).toBe(true);
      expect(isPathAuthorizedForUser('/dashboard/branches/', user, membership)).toBe(true);
      expect(isPathAuthorizedForUser(branchDetailPath, user, membership)).toBe(false);
      expect(isPathAuthorizedForUser('/dashboard', user, membership)).toBe(false);
      expect(isPathAuthorizedForUser('/dashboard/analytics', user, membership)).toBe(false);
      expect(isPathAuthorizedForUser('/dashboard/activity', user, membership)).toBe(false);
    }

    // CASHIER: POS/operational only, NEVER cafes, branches, analytics, or activity
    expect(isPathAuthorizedForUser('/dashboard/cafes', user, cashier)).toBe(false);
    expect(isPathAuthorizedForUser('/dashboard/branches', user, cashier)).toBe(false);
    expect(isPathAuthorizedForUser(branchDetailPath, user, cashier)).toBe(false);
    expect(isPathAuthorizedForUser('/dashboard/analytics', user, cashier)).toBe(false);
    expect(isPathAuthorizedForUser('/dashboard/activity', user, cashier)).toBe(false);

    // Navigation items per role
    const ownerHrefs = getDashboardNavForUser(user, owner).map((i) => i.href);
    expect(ownerHrefs).toContain('/dashboard');
    expect(ownerHrefs).toContain('/dashboard/analytics');
    expect(ownerHrefs).toContain('/dashboard/cafes');
    expect(ownerHrefs).toContain('/dashboard/branches');
    expect(ownerHrefs).toContain('/dashboard/activity');

    const managerHrefs = getDashboardNavForUser(user, tenantManager).map((i) => i.href);
    expect(managerHrefs).toContain('/manager');
    expect(managerHrefs).toContain('/dashboard/cafes');
    expect(managerHrefs).toContain('/dashboard/branches');
    expect(managerHrefs).not.toContain('/dashboard');
    expect(managerHrefs).not.toContain('/dashboard/analytics');
    expect(managerHrefs).not.toContain('/dashboard/activity');

    const cashierHrefs = getDashboardNavForUser(user, cashier).map((i) => i.href);
    expect(cashierHrefs).not.toContain('/dashboard/cafes');
    expect(cashierHrefs).not.toContain('/dashboard/branches');
    expect(cashierHrefs).not.toContain('/dashboard/analytics');
    expect(cashierHrefs).not.toContain('/dashboard/activity');
  });
});
