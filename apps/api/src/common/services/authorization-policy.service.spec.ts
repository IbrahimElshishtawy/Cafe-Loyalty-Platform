import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { PlatformRole, TenantRole } from '@prisma/client';
import {
  Permission,
  resolveRolePermissions,
} from '../authorization/permissions';
import { AuthorizationPolicyService } from './authorization-policy.service';

describe('AuthorizationPolicyService & Permission Matrix', () => {
  const mockPrisma = {
    cafe: { findFirst: jest.fn() },
    branch: { findFirst: jest.fn() },
  };

  let policy: AuthorizationPolicyService;

  beforeEach(() => {
    jest.clearAllMocks();
    policy = new AuthorizationPolicyService(mockPrisma as any);
  });

  describe('resolveRolePermissions', () => {
    it('grants all permissions to SUPER_ADMIN', () => {
      const perms = resolveRolePermissions(PlatformRole.SUPER_ADMIN, undefined);
      expect(perms.has(Permission.PLATFORM_TENANTS_MANAGE)).toBe(true);
      expect(perms.has(Permission.PLATFORM_AUDIT_READ)).toBe(true);
      expect(perms.has(Permission.OWNER_DASHBOARD_READ)).toBe(true);
      expect(perms.has(Permission.MANAGER_DASHBOARD_READ)).toBe(true);
    });

    it('grants owner and manager permissions to OWNER, but never platform admin permissions', () => {
      const perms = resolveRolePermissions(PlatformRole.USER, TenantRole.OWNER);
      expect(perms.has(Permission.OWNER_DASHBOARD_READ)).toBe(true);
      expect(perms.has(Permission.OWNER_ANALYTICS_READ)).toBe(true);
      expect(perms.has(Permission.MANAGER_DASHBOARD_READ)).toBe(true);
      expect(perms.has(Permission.PLATFORM_TENANTS_READ)).toBe(false);
      expect(perms.has(Permission.PLATFORM_AUDIT_READ)).toBe(false);
    });

    it('grants only manager permissions to MANAGER', () => {
      const perms = resolveRolePermissions(PlatformRole.USER, TenantRole.MANAGER);
      expect(perms.has(Permission.MANAGER_DASHBOARD_READ)).toBe(true);
      expect(perms.has(Permission.MANAGER_ANALYTICS_READ)).toBe(true);
      expect(perms.has(Permission.MANAGER_ACTIVITY_READ)).toBe(true);
      expect(perms.has(Permission.OWNER_DASHBOARD_READ)).toBe(false);
      expect(perms.has(Permission.PLATFORM_TENANTS_READ)).toBe(false);
    });

    it('denies all dashboard and platform admin permissions to CASHIER and Customer', () => {
      const cashierPerms = resolveRolePermissions(
        PlatformRole.USER,
        TenantRole.CASHIER,
      );
      const customerPerms = resolveRolePermissions(PlatformRole.USER, undefined);
      expect(cashierPerms.size).toBe(0);
      expect(customerPerms.size).toBe(0);
    });
  });

  describe('resolveOwnerScope', () => {
    it('rejects cafeId belonging to another tenant', async () => {
      mockPrisma.cafe.findFirst.mockResolvedValue(null);
      await expect(
        policy.resolveOwnerScope('tenant-1', { cafeId: 'foreign-cafe' }),
      ).rejects.toThrow(NotFoundException);
    });

    it('resolves valid branchId and infers cafeId', async () => {
      mockPrisma.branch.findFirst.mockResolvedValue({
        id: 'branch-1',
        cafeId: 'cafe-1',
      });
      const scope = await policy.resolveOwnerScope('tenant-1', {
        branchId: 'branch-1',
      });
      expect(scope).toEqual({
        tenantId: 'tenant-1',
        cafeId: 'cafe-1',
        branchId: 'branch-1',
      });
    });
  });

  describe('resolveManagerScope', () => {
    const managerUser = {
      id: 'user-mgr',
      fullName: 'Branch Manager',
      email: 'mgr@test.app',
      phone: null,
      platformRole: PlatformRole.USER,
    };

    it('blocks CASHIER from manager dashboard scope', async () => {
      await expect(
        policy.resolveManagerScope(
          managerUser,
          'tenant-1',
          TenantRole.CASHIER,
          'branch-1',
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('locks branch-assigned MANAGER to assigned branch and rejects mismatched branchId', async () => {
      await expect(
        policy.resolveManagerScope(
          managerUser,
          'tenant-1',
          TenantRole.MANAGER,
          'branch-1',
          'branch-2',
        ),
      ).rejects.toThrow(ForbiddenException);

      mockPrisma.branch.findFirst.mockResolvedValue({
        id: 'branch-1',
        cafeId: 'cafe-1',
      });
      const scope = await policy.resolveManagerScope(
        managerUser,
        'tenant-1',
        TenantRole.MANAGER,
        'branch-1',
      );
      expect(scope).toEqual({
        tenantId: 'tenant-1',
        branchId: 'branch-1',
        cafeId: 'cafe-1',
        isBranchLocked: true,
      });
    });
  });
});
