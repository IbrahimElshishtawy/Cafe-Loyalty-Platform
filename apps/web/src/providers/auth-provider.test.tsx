import React from 'react';
import { render, screen, waitFor, act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider, useAuth } from './auth-provider';
import { RoleGuard } from '@/components/auth/role-guard';
import { clearStoredSession, resetSessionExpiredFlag, setStoredTenantId } from '@/services/api';
import type { UserProfile } from '@/types/api';

const replaceMock = vi.fn();
let currentPathname = '/dashboard';

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: replaceMock,
  }),
  usePathname: () => currentPathname,
}));

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function AuthProbe({
  onContext,
}: {
  onContext?: (ctx: ReturnType<typeof useAuth>) => void;
}) {
  const ctx = useAuth();
  onContext?.(ctx);
  return (
    <div>
      <span data-testid="user-id">{ctx.user?.id ?? 'none'}</span>
      <span data-testid="tenant-id">{ctx.activeTenantId ?? 'none'}</span>
      <span data-testid="branch-id">{ctx.activeBranchId ?? 'none'}</span>
      <span data-testid="branch-locked">{String(ctx.isBranchLocked)}</span>
      <span data-testid="role">{ctx.effectiveRole}</span>
    </div>
  );
}

describe('AuthProvider Lifecycle, Account Switching & Scope Hardening', () => {
  beforeEach(() => {
    currentPathname = '/dashboard';
    clearStoredSession();
    resetSessionExpiredFlag();
    replaceMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('filters out suspended/inactive memberships and selects only ACTIVE/TRIAL tenant', async () => {
    setStoredTenantId('tenant-suspended');

    const profile: UserProfile = {
      id: 'u-owner',
      fullName: 'Owner',
      email: 'owner@cafe.com',
      phone: null,
      platformRole: 'USER',
      status: 'ACTIVE',
      tenantMemberships: [
        {
          tenantId: 'tenant-suspended',
          role: 'OWNER',
          status: 'ACTIVE',
          branchId: null,
          tenant: {
            id: 'tenant-suspended',
            name: 'Suspended Co',
            slug: 'susp',
            status: 'SUSPENDED',
          },
        },
        {
          tenantId: 'tenant-trial',
          role: 'OWNER',
          status: 'ACTIVE',
          branchId: null,
          tenant: {
            id: 'tenant-trial',
            name: 'Trial Co',
            slug: 'trial',
            status: 'TRIAL',
          },
        },
      ],
    };

    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/auth/me')) return Promise.resolve(jsonResponse(profile));
      if (url.includes('/cafes?limit=50')) {
        return Promise.resolve(
          jsonResponse({ data: [{ id: 'cafe-1', tenantId: 'tenant-trial', name: 'Brew', status: 'ACTIVE', description: null, logoUrl: null, createdAt: '' }], meta: { total: 1, page: 1, limit: 50, totalPages: 1 } }),
        );
      }
      if (url.includes('/branches?limit=50')) {
        return Promise.resolve(
          jsonResponse({ data: [], meta: { total: 0, page: 1, limit: 50, totalPages: 1 } }),
        );
      }
      return Promise.resolve(jsonResponse({}));
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('tenant-id').textContent).toBe('tenant-trial');
    });
    expect(localStorage.getItem('cl_active_tenant_id')).toBe('tenant-trial');
  });

  it('clears stale tenant/cafe state before login when switching accounts', async () => {
    setStoredTenantId('old-tenant-id');
    localStorage.setItem('cl_active_cafe_id', 'old-cafe-id');

    const userA: UserProfile = {
      id: 'user-a',
      fullName: 'User A',
      email: 'a@cafe.com',
      phone: null,
      platformRole: 'USER',
      status: 'ACTIVE',
      tenantMemberships: [
        {
          tenantId: 'old-tenant-id',
          role: 'OWNER',
          status: 'ACTIVE',
          branchId: null,
          tenant: { id: 'old-tenant-id', name: 'Old', slug: 'old', status: 'ACTIVE' },
        },
      ],
    };

    const userB: UserProfile = {
      id: 'user-b',
      fullName: 'Super Admin',
      email: 'admin@platform.com',
      phone: null,
      platformRole: 'SUPER_ADMIN',
      status: 'ACTIVE',
      tenantMemberships: [],
    };

    let loggedInAsB = false;
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/auth/login')) {
        loggedInAsB = true;
        return Promise.resolve(jsonResponse({ user: userB }));
      }
      if (url.includes('/auth/me')) {
        return Promise.resolve(jsonResponse(loggedInAsB ? userB : userA));
      }
      return Promise.resolve(
        jsonResponse({ data: [], meta: { total: 0, page: 1, limit: 50, totalPages: 1 } }),
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    let authApi!: ReturnType<typeof useAuth>;
    render(
      <AuthProvider>
        <AuthProbe onContext={(c) => (authApi = c)} />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('user-id').textContent).toBe('user-a');
      expect(screen.getByTestId('tenant-id').textContent).toBe('old-tenant-id');
    });

    await act(async () => {
      await authApi.login('admin@platform.com', 'secret123');
    });

    await waitFor(() => {
      expect(screen.getByTestId('user-id').textContent).toBe('user-b');
      expect(screen.getByTestId('tenant-id').textContent).toBe('none');
      expect(screen.getByTestId('role').textContent).toBe('SUPER_ADMIN');
    });

    expect(localStorage.getItem('cl_active_tenant_id')).toBeNull();
    expect(localStorage.getItem('cl_active_cafe_id')).toBeNull();
  });

  it('locks branch-assigned MANAGER to assigned branch and ignores setActiveBranchId overrides', async () => {
    const branchManagerProfile: UserProfile = {
      id: 'u-mgr',
      fullName: 'Branch Mgr',
      email: 'bm@cafe.com',
      phone: null,
      platformRole: 'USER',
      status: 'ACTIVE',
      tenantMemberships: [
        {
          tenantId: 't-1',
          role: 'MANAGER',
          status: 'ACTIVE',
          branchId: 'branch-locked-1',
          tenant: { id: 't-1', name: 'Cafe One', slug: 'c1', status: 'ACTIVE' },
        },
      ],
    };

    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/auth/me')) return Promise.resolve(jsonResponse(branchManagerProfile));
      if (url.includes('/cafes?limit=50')) {
        return Promise.resolve(
          jsonResponse({ data: [{ id: 'cafe-1', tenantId: 't-1', name: 'Cafe', status: 'ACTIVE', description: null, logoUrl: null, createdAt: '' }], meta: { total: 1, page: 1, limit: 50, totalPages: 1 } }),
        );
      }
      if (url.includes('/branches?limit=50')) {
        return Promise.resolve(
          jsonResponse({
            data: [
              { id: 'branch-locked-1', tenantId: 't-1', cafeId: 'cafe-1', name: 'Downtown', status: 'ACTIVE', address: null, latitude: null, longitude: null, geofenceRadius: 100, createdAt: '' },
              { id: 'branch-other-2', tenantId: 't-1', cafeId: 'cafe-1', name: 'Uptown', status: 'ACTIVE', address: null, latitude: null, longitude: null, geofenceRadius: 100, createdAt: '' },
            ],
            meta: { total: 2, page: 1, limit: 50, totalPages: 1 },
          }),
        );
      }
      return Promise.resolve(jsonResponse({}));
    });
    vi.stubGlobal('fetch', fetchMock);

    let authApi!: ReturnType<typeof useAuth>;
    render(
      <AuthProvider>
        <AuthProbe onContext={(c) => (authApi = c)} />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('branch-locked').textContent).toBe('true');
      expect(screen.getByTestId('branch-id').textContent).toBe('branch-locked-1');
    });

    // Attempt to switch to another branch — must remain locked
    act(() => {
      authApi.setActiveBranchId('branch-other-2');
    });
    expect(screen.getByTestId('branch-id').textContent).toBe('branch-locked-1');
  });

  it('redirects to /login?reason=expired on protected routes when refresh fails, but never on customer routes', async () => {
    currentPathname = '/dashboard';

    const profile: UserProfile = {
      id: 'u-1',
      fullName: 'Owner',
      email: 'o@cafe.com',
      phone: null,
      platformRole: 'USER',
      status: 'ACTIVE',
      tenantMemberships: [],
    };

    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/auth/me')) return Promise.resolve(jsonResponse(profile));
      return Promise.resolve(jsonResponse({ message: 'Unauthorized' }, 401));
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('user-id').textContent).toBe('u-1');
    });

    // Trigger an authenticated request whose refresh fails permanently
    const { apiRequest } = await import('@/services/api');
    await act(async () => {
      await expect(apiRequest('/dashboard/overview')).rejects.toThrow();
    });

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith('/login?reason=expired');
      expect(screen.getByTestId('user-id').textContent).toBe('none');
    });
  });

  it('does NOT redirect anonymous customers on /c/cafe/branch when /auth/me returns 401', async () => {
    currentPathname = '/c/roast-brew/main';

    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse({ message: 'Unauthorized' }, 401));
    vi.stubGlobal('fetch', fetchMock);

    render(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('user-id').textContent).toBe('none');
    });

    expect(replaceMock).not.toHaveBeenCalled();
  });

  it('AUD-6.1-M2: preserves /login?reason=expired without RoleGuard overwriting it with /login?next=...', async () => {
    currentPathname = '/dashboard';

    const ownerProfile: UserProfile = {
      id: 'u-owner',
      fullName: 'Owner',
      email: 'owner@cafe.com',
      phone: null,
      platformRole: 'USER',
      status: 'ACTIVE',
      tenantMemberships: [
        {
          tenantId: 't-1',
          role: 'OWNER',
          status: 'ACTIVE',
          branchId: null,
          tenant: { id: 't-1', name: 'Cafe', slug: 'cafe', status: 'ACTIVE' },
        },
      ],
    };

    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/auth/me')) return Promise.resolve(jsonResponse(ownerProfile));
      if (url.includes('/cafes?limit=50')) {
        return Promise.resolve(
          jsonResponse({ data: [], meta: { total: 0, page: 1, limit: 50, totalPages: 1 } }),
        );
      }
      return Promise.resolve(jsonResponse({ message: 'Unauthorized' }, 401));
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <AuthProvider>
        <RoleGuard allowedTenantRoles={['OWNER']}>
          <div>Protected Owner Content</div>
        </RoleGuard>
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Protected Owner Content')).toBeInTheDocument();
    });

    const { apiRequest } = await import('@/services/api');
    await act(async () => {
      await expect(apiRequest('/dashboard/overview')).rejects.toThrow();
    });

    await waitFor(() => {
      expect(screen.queryByText('Protected Owner Content')).not.toBeInTheDocument();
      expect(replaceMock).toHaveBeenCalledWith('/login?reason=expired');
    });

    expect(replaceMock).toHaveBeenCalledTimes(1);
    expect(replaceMock).not.toHaveBeenCalledWith(expect.stringContaining('next='));
  });

  it('AUD-6.1-L4: register clears stale tenant/cafe state before authenticating the new user', async () => {
    setStoredTenantId('stale-tenant');
    localStorage.setItem('cl_active_cafe_id', 'stale-cafe');

    const oldUser: UserProfile = {
      id: 'old-user',
      fullName: 'Old User',
      email: 'old@cafe.com',
      phone: null,
      platformRole: 'USER',
      status: 'ACTIVE',
      tenantMemberships: [
        {
          tenantId: 'stale-tenant',
          role: 'OWNER',
          status: 'ACTIVE',
          branchId: null,
          tenant: { id: 'stale-tenant', name: 'Old', slug: 'old', status: 'ACTIVE' },
        },
      ],
    };

    const newUser: UserProfile = {
      id: 'new-user',
      fullName: 'New User',
      email: 'new@cafe.com',
      phone: null,
      platformRole: 'USER',
      status: 'ACTIVE',
      tenantMemberships: [],
    };

    let registered = false;
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/auth/register')) {
        registered = true;
        return Promise.resolve(jsonResponse({ user: newUser }));
      }
      if (url.includes('/auth/me')) {
        return Promise.resolve(jsonResponse(registered ? newUser : oldUser));
      }
      return Promise.resolve(
        jsonResponse({ data: [], meta: { total: 0, page: 1, limit: 50, totalPages: 1 } }),
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    let authApi!: ReturnType<typeof useAuth>;
    render(
      <AuthProvider>
        <AuthProbe onContext={(c) => (authApi = c)} />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('user-id').textContent).toBe('old-user');
      expect(screen.getByTestId('tenant-id').textContent).toBe('stale-tenant');
    });

    await act(async () => {
      await authApi.register({
        fullName: 'New User',
        email: 'new@cafe.com',
        password: 'password123',
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId('user-id').textContent).toBe('new-user');
      expect(screen.getByTestId('tenant-id').textContent).toBe('none');
    });
    expect(localStorage.getItem('cl_active_tenant_id')).toBeNull();
    expect(localStorage.getItem('cl_active_cafe_id')).toBeNull();
  });

  it('AUD-6.1-L4: logout clears local session state even when /auth/logout fails', async () => {
    setStoredTenantId('t-1');
    localStorage.setItem('cl_active_cafe_id', 'c-1');

    const profile: UserProfile = {
      id: 'u-1',
      fullName: 'Owner',
      email: 'owner@cafe.com',
      phone: null,
      platformRole: 'USER',
      status: 'ACTIVE',
      tenantMemberships: [
        {
          tenantId: 't-1',
          role: 'OWNER',
          status: 'ACTIVE',
          branchId: null,
          tenant: { id: 't-1', name: 'Cafe', slug: 'cafe', status: 'ACTIVE' },
        },
      ],
    };

    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/auth/me')) return Promise.resolve(jsonResponse(profile));
      if (url.includes('/auth/logout')) {
        return Promise.resolve(jsonResponse({ message: 'Server error' }, 500));
      }
      return Promise.resolve(
        jsonResponse({ data: [], meta: { total: 0, page: 1, limit: 50, totalPages: 1 } }),
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    let authApi!: ReturnType<typeof useAuth>;
    render(
      <AuthProvider>
        <AuthProbe onContext={(c) => (authApi = c)} />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('user-id').textContent).toBe('u-1');
    });

    await act(async () => {
      await authApi.logout();
    });

    await waitFor(() => {
      expect(screen.getByTestId('user-id').textContent).toBe('none');
      expect(screen.getByTestId('tenant-id').textContent).toBe('none');
    });
    expect(localStorage.getItem('cl_active_tenant_id')).toBeNull();
    expect(localStorage.getItem('cl_active_cafe_id')).toBeNull();
  });

  it('refreshCafes updates AuthProvider cafe list without auto-switching away from valid active cafe', async () => {
    const ownerProfile: UserProfile = {
      id: 'u-owner',
      fullName: 'Owner',
      email: 'owner@cafe.com',
      phone: null,
      platformRole: 'USER',
      status: 'ACTIVE',
      tenantMemberships: [
        {
          tenantId: 't-1',
          role: 'OWNER',
          status: 'ACTIVE',
          branchId: null,
          tenant: { id: 't-1', name: 'Roast Co', slug: 'roast', status: 'ACTIVE' },
        },
      ],
    };

    const cafe1 = {
      id: '11111111-1111-4111-8111-111111111111',
      tenantId: 't-1',
      name: 'First Cafe',
      status: 'ACTIVE' as const,
      description: null,
      logoUrl: null,
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const cafe2 = {
      id: '22222222-2222-4222-8222-222222222222',
      tenantId: 't-1',
      name: 'Second Cafe',
      status: 'ACTIVE' as const,
      description: null,
      logoUrl: null,
      createdAt: '2026-01-02T00:00:00.000Z',
    };

    let cafeList = [cafe1];

    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/auth/me')) return Promise.resolve(jsonResponse(ownerProfile));
      if (url.includes('/cafes?limit=50')) {
        return Promise.resolve(
          jsonResponse({
            data: cafeList,
            meta: { total: cafeList.length, page: 1, limit: 50, totalPages: 1 },
          }),
        );
      }
      if (url.includes('/branches?limit=50')) {
        return Promise.resolve(
          jsonResponse({ data: [], meta: { total: 0, page: 1, limit: 50, totalPages: 1 } }),
        );
      }
      return Promise.resolve(jsonResponse({}));
    });
    vi.stubGlobal('fetch', fetchMock);

    let authApi!: ReturnType<typeof useAuth>;
    render(
      <AuthProvider>
        <AuthProbe onContext={(c) => (authApi = c)} />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(authApi.cafes).toHaveLength(1);
      expect(authApi.selectedCafeId).toBe(cafe1.id);
    });

    // Backend now returns newly created cafe2 first (createdAt desc)
    cafeList = [cafe2, cafe1];

    await act(async () => {
      await authApi.refreshCafes();
    });

    await waitFor(() => {
      expect(authApi.cafes).toHaveLength(2);
      expect(authApi.cafes.map((c) => c.id)).toEqual([cafe2.id, cafe1.id]);
    });
    // Preserves current active cafe selection without auto-switching to cafe2
    expect(authApi.selectedCafeId).toBe(cafe1.id);
    expect(authApi.activeCafe?.id).toBe(cafe1.id);
  });

  it('resets dependent branch selection when the selected cafe becomes inactive or invalid', async () => {
    const ownerProfile: UserProfile = {
      id: 'u-owner',
      fullName: 'Owner',
      email: 'owner@cafe.com',
      phone: null,
      platformRole: 'USER',
      status: 'ACTIVE',
      tenantMemberships: [
        {
          tenantId: 't-1',
          role: 'OWNER',
          status: 'ACTIVE',
          branchId: null,
          tenant: { id: 't-1', name: 'Roast Co', slug: 'roast', status: 'ACTIVE' },
        },
      ],
    };

    const cafe1Id = '11111111-1111-4111-8111-111111111111';
    const cafe2Id = '22222222-2222-4222-8222-222222222222';
    const branch1Id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

    let cafe1Status: 'ACTIVE' | 'INACTIVE' = 'ACTIVE';

    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/auth/me')) return Promise.resolve(jsonResponse(ownerProfile));
      if (url.includes('/cafes?limit=50')) {
        return Promise.resolve(
          jsonResponse({
            data: [
              { id: cafe1Id, tenantId: 't-1', name: 'Cafe 1', status: cafe1Status, description: null, logoUrl: null, createdAt: '' },
              { id: cafe2Id, tenantId: 't-1', name: 'Cafe 2', status: 'ACTIVE', description: null, logoUrl: null, createdAt: '' },
            ],
            meta: { total: 2, page: 1, limit: 50, totalPages: 1 },
          }),
        );
      }
      if (url.includes(`/cafes/${cafe1Id}/branches?limit=50`)) {
        return Promise.resolve(
          jsonResponse({
            data: [
              { id: branch1Id, tenantId: 't-1', cafeId: cafe1Id, name: 'Main Branch', status: 'ACTIVE', address: null, latitude: null, longitude: null, geofenceRadius: 100, createdAt: '' },
            ],
            meta: { total: 1, page: 1, limit: 50, totalPages: 1 },
          }),
        );
      }
      if (url.includes(`/cafes/${cafe2Id}/branches?limit=50`)) {
        return Promise.resolve(
          jsonResponse({ data: [], meta: { total: 0, page: 1, limit: 50, totalPages: 1 } }),
        );
      }
      return Promise.resolve(jsonResponse({}));
    });
    vi.stubGlobal('fetch', fetchMock);

    let authApi!: ReturnType<typeof useAuth>;
    render(
      <AuthProvider>
        <AuthProbe onContext={(c) => (authApi = c)} />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(authApi.selectedCafeId).toBe(cafe1Id);
      expect(authApi.branches).toHaveLength(1);
    });

    act(() => {
      authApi.setActiveBranchId(branch1Id);
    });

    await waitFor(() => {
      expect(screen.getByTestId('branch-id').textContent).toBe(branch1Id);
      expect(localStorage.getItem('cl_active_branch_id')).toBe(branch1Id);
    });

    // Deactivate cafe1 and refresh
    cafe1Status = 'INACTIVE';
    await act(async () => {
      await authApi.refreshCafes();
    });

    await waitFor(() => {
      // Selected cafe falls back to active cafe2 and stale branch1 is cleared
      expect(authApi.selectedCafeId).toBe(cafe2Id);
      expect(screen.getByTestId('branch-id').textContent).toBe('none');
    });
    expect(localStorage.getItem('cl_active_branch_id')).toBeNull();
  });

  it('clears old tenant cafe and branch data when switching tenants', async () => {
    const multiTenantProfile: UserProfile = {
      id: 'u-multi',
      fullName: 'Multi Owner',
      email: 'multi@cafe.com',
      phone: null,
      platformRole: 'USER',
      status: 'ACTIVE',
      tenantMemberships: [
        {
          tenantId: 'tenant-a',
          role: 'OWNER',
          status: 'ACTIVE',
          branchId: null,
          tenant: { id: 'tenant-a', name: 'Tenant A', slug: 'ta', status: 'ACTIVE' },
        },
        {
          tenantId: 'tenant-b',
          role: 'OWNER',
          status: 'ACTIVE',
          branchId: null,
          tenant: { id: 'tenant-b', name: 'Tenant B', slug: 'tb', status: 'ACTIVE' },
        },
      ],
    };

    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      const tenantHeader = headers['X-Tenant-Id'];
      if (url.includes('/auth/me')) return Promise.resolve(jsonResponse(multiTenantProfile));
      if (url.includes('/cafes?limit=50')) {
        if (tenantHeader === 'tenant-a') {
          return Promise.resolve(
            jsonResponse({
              data: [{ id: 'cafe-a', tenantId: 'tenant-a', name: 'Cafe A', status: 'ACTIVE', description: null, logoUrl: null, createdAt: '' }],
              meta: { total: 1, page: 1, limit: 50, totalPages: 1 },
            }),
          );
        }
        return Promise.resolve(
          jsonResponse({
            data: [{ id: 'cafe-b', tenantId: 'tenant-b', name: 'Cafe B', status: 'ACTIVE', description: null, logoUrl: null, createdAt: '' }],
            meta: { total: 1, page: 1, limit: 50, totalPages: 1 },
          }),
        );
      }
      if (url.includes('/branches?limit=50')) {
        return Promise.resolve(
          jsonResponse({ data: [], meta: { total: 0, page: 1, limit: 50, totalPages: 1 } }),
        );
      }
      return Promise.resolve(jsonResponse({}));
    });
    vi.stubGlobal('fetch', fetchMock);

    let authApi!: ReturnType<typeof useAuth>;
    render(
      <AuthProvider>
        <AuthProbe onContext={(c) => (authApi = c)} />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('tenant-id').textContent).toBe('tenant-a');
      expect(authApi.cafes.map((c) => c.id)).toEqual(['cafe-a']);
    });

    act(() => {
      authApi.setActiveTenantId('tenant-b');
    });

    await waitFor(() => {
      expect(screen.getByTestId('tenant-id').textContent).toBe('tenant-b');
      expect(authApi.cafes.map((c) => c.id)).toEqual(['cafe-b']);
      expect(authApi.selectedCafeId).toBe('cafe-b');
    });
    expect(authApi.cafes.some((c) => c.tenantId === 'tenant-a')).toBe(false);
  });
});
