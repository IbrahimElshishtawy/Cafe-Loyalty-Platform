import React, { useEffect } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RoleGuard } from './role-guard';
import { AdminShell } from '@/components/layout/admin-shell';
import { AppShell } from '@/components/layout/app-shell';
import { ManagerShell } from '@/components/layout/manager-shell';
import { Permission } from '@/lib/permissions';
import { AppPreferencesProvider } from '@/providers/app-provider';
import type { TenantMembershipSummary, UserProfile } from '@/types/api';

const replaceMock = vi.fn();
let mockedPathname = '/dashboard';

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: replaceMock,
  }),
  usePathname: () => mockedPathname,
}));

let mockedAuthState: Record<string, unknown> = {};

vi.mock('@/providers/auth-provider', () => ({
  useAuth: () => mockedAuthState,
}));

function makeBaseAuth(overrides: Record<string, unknown> = {}) {
  return {
    user: null,
    loading: false,
    sessionExpired: false,
    activeMemberships: [],
    activeTenantId: null,
    activeTenant: null,
    cafes: [],
    selectedCafeId: null,
    activeCafe: null,
    branches: [],
    activeBranchId: null,
    assignedBranchId: null,
    effectiveRole: 'USER',
    isPlatformAdmin: false,
    isOwner: false,
    isManager: false,
    isBranchLocked: false,
    isTenantWideManager: false,
    isCashier: false,
    setActiveTenantId: vi.fn(),
    setActiveCafeId: vi.fn(),
    setActiveBranchId: vi.fn(),
    clearTenantContext: vi.fn(),
    refreshSession: vi.fn(),
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
    ...overrides,
  };
}

describe('RoleGuard Behavior & Role-Scoped Shells', () => {
  beforeEach(() => {
    replaceMock.mockReset();
    mockedPathname = '/dashboard';
    mockedAuthState = makeBaseAuth();
  });

  it('prevents protected content from rendering and prevents child API calls when unauthenticated', async () => {
    const childApiCall = vi.fn();
    function ProtectedPage() {
      useEffect(() => {
        childApiCall();
      }, []);
      return <div>Secret Owner Data</div>;
    }

    mockedPathname = '/dashboard/branches';
    mockedAuthState = makeBaseAuth({ user: null, loading: false });

    render(
      <RoleGuard allowedTenantRoles={['OWNER']}>
        <ProtectedPage />
      </RoleGuard>,
    );

    expect(screen.queryByText('Secret Owner Data')).not.toBeInTheDocument();
    expect(childApiCall).not.toHaveBeenCalled();

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith(
        '/login?next=%2Fdashboard%2Fbranches',
      );
    });
  });

  it('redirects unauthorized CASHIER away from /admin without mounting children', async () => {
    const cashierUser: UserProfile = {
      id: 'u-cashier',
      fullName: 'Cashier',
      email: 'c@cafe.com',
      phone: null,
      platformRole: 'USER',
      status: 'ACTIVE',
    };
    const cashierTenant: TenantMembershipSummary = {
      tenantId: 't-1',
      role: 'CASHIER',
      status: 'ACTIVE',
      branchId: 'b-1',
      tenant: { id: 't-1', name: 'Cafe', slug: 'cafe', status: 'ACTIVE' },
    };

    mockedPathname = '/admin';
    mockedAuthState = makeBaseAuth({
      user: cashierUser,
      activeTenant: cashierTenant,
      isCashier: true,
      effectiveRole: 'CASHIER',
    });

    const onMount = vi.fn();
    function AdminSecret() {
      useEffect(() => {
        onMount();
      }, []);
      return <div>Admin Only Panel</div>;
    }

    render(
      <RoleGuard
        allowedPlatformRoles={['SUPER_ADMIN']}
        requiredPermissions={[Permission.PLATFORM_TENANTS_READ]}
        unauthorizedRedirect="/unauthorized"
      >
        <AdminSecret />
      </RoleGuard>,
    );

    expect(screen.queryByText('Admin Only Panel')).not.toBeInTheDocument();
    expect(onMount).not.toHaveBeenCalled();

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith('/unauthorized');
    });
  });

  it('renders protected content for authorized OWNER', () => {
    const ownerUser: UserProfile = {
      id: 'u-owner',
      fullName: 'Owner',
      email: 'o@cafe.com',
      phone: null,
      platformRole: 'USER',
      status: 'ACTIVE',
    };
    const ownerTenant: TenantMembershipSummary = {
      tenantId: 't-1',
      role: 'OWNER',
      status: 'ACTIVE',
      branchId: null,
      tenant: { id: 't-1', name: 'Cafe', slug: 'cafe', status: 'ACTIVE' },
    };

    mockedPathname = '/dashboard';
    mockedAuthState = makeBaseAuth({
      user: ownerUser,
      activeTenant: ownerTenant,
      isOwner: true,
      effectiveRole: 'OWNER',
    });

    render(
      <RoleGuard
        allowedTenantRoles={['OWNER']}
        requiredPermissions={[Permission.OWNER_DASHBOARD_READ]}
      >
        <div>Owner Overview Content</div>
      </RoleGuard>,
    );

    expect(screen.getByText('Owner Overview Content')).toBeInTheDocument();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it('hides branch selector for branch-locked manager in ManagerShell and shows locked badge', () => {
    const mgrUser: UserProfile = {
      id: 'u-bm',
      fullName: 'Branch Manager',
      email: 'bm@cafe.com',
      phone: null,
      platformRole: 'USER',
      status: 'ACTIVE',
    };
    const mgrTenant: TenantMembershipSummary = {
      tenantId: 't-1',
      role: 'MANAGER',
      status: 'ACTIVE',
      branchId: 'branch-1',
      tenant: { id: 't-1', name: 'Cafe', slug: 'cafe', status: 'ACTIVE' },
    };

    mockedPathname = '/manager';
    mockedAuthState = makeBaseAuth({
      user: mgrUser,
      activeTenant: mgrTenant,
      activeMemberships: [mgrTenant],
      branches: [
        { id: 'branch-1', name: 'Downtown', tenantId: 't-1', cafeId: 'c-1', status: 'ACTIVE' },
        { id: 'branch-2', name: 'Uptown', tenantId: 't-1', cafeId: 'c-1', status: 'ACTIVE' },
      ],
      activeBranchId: 'branch-1',
      assignedBranchId: 'branch-1',
      isManager: true,
      isBranchLocked: true,
      effectiveRole: 'BRANCH_MANAGER',
    });

    render(
      <AppPreferencesProvider>
        <ManagerShell>
          <div>Manager Workspace</div>
        </ManagerShell>
      </AppPreferencesProvider>,
    );

    expect(screen.getByTestId('manager-locked-branch-badge')).toBeInTheDocument();
    expect(screen.queryByTestId('manager-branch-selector')).not.toBeInTheDocument();
  });

  it('shows minimal POS-only navigation for CASHIER in AppShell (no Owner analytics or Manager links)', () => {
    const cashierUser: UserProfile = {
      id: 'u-c',
      fullName: 'Cashier One',
      email: 'c@cafe.com',
      phone: null,
      platformRole: 'USER',
      status: 'ACTIVE',
    };
    const cashierTenant: TenantMembershipSummary = {
      tenantId: 't-1',
      role: 'CASHIER',
      status: 'ACTIVE',
      branchId: 'branch-1',
      tenant: { id: 't-1', name: 'Cafe', slug: 'cafe', status: 'ACTIVE' },
    };

    mockedPathname = '/dashboard/purchases';
    mockedAuthState = makeBaseAuth({
      user: cashierUser,
      activeTenant: cashierTenant,
      activeMemberships: [cashierTenant],
      isCashier: true,
      effectiveRole: 'CASHIER',
    });

    render(
      <AppPreferencesProvider>
        <AppShell>
          <div>POS Screen</div>
        </AppShell>
      </AppPreferencesProvider>,
    );

    const links = screen.getAllByRole('link').map((el) => el.getAttribute('href'));
    expect(links).toContain('/dashboard/purchases');
    expect(links).toContain('/dashboard/customers');
    expect(links).toContain('/dashboard/loyalty');
    expect(links).toContain('/dashboard/qr');
    expect(links).not.toContain('/dashboard/analytics');
    expect(links).not.toContain('/dashboard/branches');
    expect(links).not.toContain('/manager');
    expect(links).not.toContain('/admin');
  });

  it('AUD-6.1-M2: RoleGuard does not issue /login?next= redirect while sessionExpired is true', () => {
    mockedPathname = '/dashboard/branches';
    mockedAuthState = makeBaseAuth({
      user: null,
      loading: false,
      sessionExpired: true,
    });

    render(
      <RoleGuard allowedTenantRoles={['OWNER']}>
        <div>Protected Content</div>
      </RoleGuard>,
    );

    expect(screen.queryByText('Protected Content')).not.toBeInTheDocument();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it('AUD-6.1-L4: AdminShell clears stale activeTenantId on mount', async () => {
    const clearTenantContextMock = vi.fn();
    const adminUser: UserProfile = {
      id: 'u-admin',
      fullName: 'Super Admin',
      email: 'admin@platform.com',
      phone: null,
      platformRole: 'SUPER_ADMIN',
      status: 'ACTIVE',
    };

    mockedPathname = '/admin';
    mockedAuthState = makeBaseAuth({
      user: adminUser,
      isPlatformAdmin: true,
      effectiveRole: 'SUPER_ADMIN',
      activeTenantId: 'stale-tenant-uuid',
      clearTenantContext: clearTenantContextMock,
    });

    render(
      <AppPreferencesProvider>
        <AdminShell>
          <div>Admin Content</div>
        </AdminShell>
      </AppPreferencesProvider>,
    );

    await waitFor(() => {
      expect(clearTenantContextMock).toHaveBeenCalledTimes(1);
    });
  });
});
