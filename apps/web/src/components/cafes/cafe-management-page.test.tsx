import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DashboardCafesPage from '@/app/dashboard/cafes/page';
import { ToastProvider } from '@/components/ui/toast';
import { AppPreferencesProvider } from '@/providers/app-provider';
import { AuthProvider, useAuth } from '@/providers/auth-provider';
import { clearStoredSession, resetSessionExpiredFlag } from '@/services/api';
import type { CafeItem, UserProfile } from '@/types/api';

const replaceMock = vi.fn();
let currentPathname = '/dashboard/cafes';

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: replaceMock,
  }),
  usePathname: () => currentPathname,
}));

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const CAFE_1_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CAFE_2_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const BRANCH_1_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeProfile(
  role: 'OWNER' | 'MANAGER' | 'CASHIER',
  branchId: string | null = null,
): UserProfile {
  return {
    id: `user-${role.toLowerCase()}`,
    fullName: `${role} User`,
    email: `${role.toLowerCase()}@cafe.com`,
    phone: null,
    platformRole: 'USER',
    status: 'ACTIVE',
    tenantMemberships: [
      {
        tenantId: TENANT_ID,
        role,
        status: 'ACTIVE',
        branchId,
        tenant: {
          id: TENANT_ID,
          name: 'Roast Holdings',
          slug: 'roast-holdings',
          status: 'ACTIVE',
        },
      },
    ],
  };
}

function makeCafe(overrides: Partial<CafeItem> = {}): CafeItem {
  return {
    id: CAFE_1_ID,
    tenantId: TENANT_ID,
    publicCode: 'cf_abc123def456',
    name: 'Roast & Brew',
    description: 'Artisanal espresso bar',
    logoUrl: 'https://cdn.example.com/roast.png',
    status: 'ACTIVE',
    createdAt: '2026-01-10T10:00:00.000Z',
    updatedAt: '2026-01-12T12:30:00.000Z',
    loyaltyRule: {
      id: 'rule-1',
      amountPerPoint: '10.00',
      minRedeemPoints: 50,
      currency: 'EGP',
    },
    _count: {
      branches: 2,
      memberships: 120,
    },
    ...overrides,
  };
}

function AuthStateObserver({
  onChange,
}: {
  onChange: (ctx: ReturnType<typeof useAuth>) => void;
}) {
  const ctx = useAuth();
  onChange(ctx);
  return null;
}

function renderCafesPage(onAuthChange?: (ctx: ReturnType<typeof useAuth>) => void) {
  return render(
    <AppPreferencesProvider>
      <ToastProvider>
        <AuthProvider>
          {onAuthChange && <AuthStateObserver onChange={onAuthChange} />}
          <DashboardCafesPage />
        </AuthProvider>
      </ToastProvider>
    </AppPreferencesProvider>,
  );
}

describe('Phase 6.2.4 — Cafe Management (/dashboard/cafes)', () => {
  beforeEach(() => {
    currentPathname = '/dashboard/cafes';
    clearStoredSession();
    resetSessionExpiredFlag();
    replaceMock.mockReset();
    localStorage.setItem('cl_locale', 'en');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('1 & 15. Owner lists cafes with verified fields and exposes no search or delete controls', async () => {
    const owner = makeProfile('OWNER');
    const cafe1 = makeCafe();
    const cafe2 = makeCafe({
      id: CAFE_2_ID,
      publicCode: 'cf_999888777666',
      name: 'Bean Lab',
      description: 'Pour-over studio',
      status: 'INACTIVE',
      _count: { branches: 1, memberships: 15 },
    });

    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/auth/me')) return Promise.resolve(jsonResponse(owner));
      if (url.includes('/branches?limit=50')) {
        return Promise.resolve(
          jsonResponse({ data: [], meta: { total: 0, page: 1, limit: 50, totalPages: 1 } }),
        );
      }
      if (url.includes('/cafes')) {
        return Promise.resolve(
          jsonResponse({
            data: [cafe1, cafe2],
            meta: { total: 2, page: 1, limit: 20, totalPages: 1 },
          }),
        );
      }
      return Promise.resolve(jsonResponse({}));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderCafesPage();

    await waitFor(() => {
      expect(screen.getAllByText('Roast & Brew').length).toBeGreaterThan(0);
      expect(screen.getAllByText('Bean Lab').length).toBeGreaterThan(0);
    });

    expect(screen.getAllByText('cf_abc123def456').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Artisanal espresso bar').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/1 pt \/ 10\.00 EGP/).length).toBeGreaterThan(0);
    expect(screen.getByTestId('create-cafe-button')).toBeInTheDocument();

    // No unsupported search input or delete button
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText(/search/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /delete|remove/i })).not.toBeInTheDocument();
  });

  it('2 & 10. Owner creates a cafe with decimal-safe payload and refreshes AuthProvider without auto-switching', async () => {
    const owner = makeProfile('OWNER');
    const cafe1 = makeCafe();
    const createdCafe = makeCafe({
      id: CAFE_2_ID,
      publicCode: 'cf_newcafe001',
      name: 'Velvet Espresso',
      description: 'Downtown roastery',
      loyaltyRule: {
        id: 'rule-2',
        amountPerPoint: '12.50',
        minRedeemPoints: 40,
        currency: 'SAR',
      },
      _count: { branches: 0, memberships: 0 },
    });

    let currentCafes = [cafe1];
    let capturedPostBody: Record<string, unknown> | null = null;

    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/auth/me')) return Promise.resolve(jsonResponse(owner));
      if (url.includes('/branches?limit=50')) {
        return Promise.resolve(
          jsonResponse({ data: [], meta: { total: 0, page: 1, limit: 50, totalPages: 1 } }),
        );
      }
      if (url.endsWith('/cafes') && init?.method === 'POST') {
        capturedPostBody = JSON.parse(String(init.body));
        currentCafes = [createdCafe, cafe1];
        return Promise.resolve(jsonResponse(createdCafe, 201));
      }
      if (url.includes('/cafes')) {
        return Promise.resolve(
          jsonResponse({
            data: currentCafes,
            meta: { total: currentCafes.length, page: 1, limit: 20, totalPages: 1 },
          }),
        );
      }
      return Promise.resolve(jsonResponse({}));
    });
    vi.stubGlobal('fetch', fetchMock);

    let authCtx!: ReturnType<typeof useAuth>;
    renderCafesPage((ctx) => (authCtx = ctx));

    await waitFor(() => {
      expect(screen.getAllByText('Roast & Brew').length).toBeGreaterThan(0);
      expect(authCtx.selectedCafeId).toBe(CAFE_1_ID);
    });

    fireEvent.click(screen.getByTestId('create-cafe-button'));
    const form = await screen.findByTestId('create-cafe-form');

    // Verify loyalty inputs start empty (no fabricated defaults)
    expect((within(form).getByLabelText(/Amount \/ Point/i) as HTMLInputElement).value).toBe('');
    expect((within(form).getByLabelText(/Min Redeem Points/i) as HTMLInputElement).value).toBe('');
    expect((within(form).getByLabelText(/Currency/i) as HTMLInputElement).value).toBe('');

    fireEvent.change(within(form).getByLabelText(/Cafe Name/i), {
      target: { value: 'Velvet Espresso' },
    });
    fireEvent.change(within(form).getByLabelText(/Description/i), {
      target: { value: 'Downtown roastery' },
    });
    fireEvent.change(within(form).getByLabelText(/Amount \/ Point/i), {
      target: { value: '12.50' },
    });
    fireEvent.change(within(form).getByLabelText(/Min Redeem Points/i), {
      target: { value: '40' },
    });
    fireEvent.change(within(form).getByLabelText(/Currency/i), {
      target: { value: 'sar' },
    });

    fireEvent.submit(form);

    await waitFor(() => {
      expect(screen.getAllByText('Velvet Espresso').length).toBeGreaterThan(0);
    });

    expect(capturedPostBody).toEqual({
      name: 'Velvet Espresso',
      description: 'Downtown roastery',
      amountPerPoint: '12.50',
      minRedeemPoints: 40,
      currency: 'SAR',
    });

    // AuthProvider refreshed with the new cafe while preserving active selection
    await waitFor(() => {
      expect(authCtx.cafes.map((c) => c.id)).toContain(CAFE_2_ID);
    });
    expect(authCtx.selectedCafeId).toBe(CAFE_1_ID);
  });

  it('3. Owner updates cafe metadata and confirms status change via confirmation dialog', async () => {
    const owner = makeProfile('OWNER');
    let cafe1 = makeCafe();
    let capturedPatchBody: Record<string, unknown> | null = null;

    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/auth/me')) return Promise.resolve(jsonResponse(owner));
      if (url.includes('/branches?limit=50')) {
        return Promise.resolve(
          jsonResponse({ data: [], meta: { total: 0, page: 1, limit: 50, totalPages: 1 } }),
        );
      }
      if (url.includes(`/cafes/${CAFE_1_ID}`) && init?.method === 'PATCH') {
        capturedPatchBody = JSON.parse(String(init.body));
        cafe1 = {
          ...cafe1,
          name: String(capturedPatchBody?.name ?? cafe1.name),
          status: (capturedPatchBody?.status as CafeItem['status']) ?? cafe1.status,
        };
        return Promise.resolve(jsonResponse(cafe1));
      }
      if (url.includes('/cafes')) {
        return Promise.resolve(
          jsonResponse({
            data: [cafe1],
            meta: { total: 1, page: 1, limit: 20, totalPages: 1 },
          }),
        );
      }
      return Promise.resolve(jsonResponse({}));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderCafesPage();

    await waitFor(() => {
      expect(screen.getAllByText('Roast & Brew').length).toBeGreaterThan(0);
    });

    fireEvent.click(screen.getAllByRole('button', { name: /Edit Roast & Brew/i })[0]);
    const form = await screen.findByTestId('edit-cafe-form');

    fireEvent.change(within(form).getByLabelText(/Cafe Name/i), {
      target: { value: 'Roast & Brew Flagship' },
    });
    fireEvent.change(within(form).getByLabelText(/Cafe Status/i), {
      target: { value: 'SUSPENDED' },
    });

    fireEvent.submit(form);

    // Confirmation dialog must appear before PATCH is sent
    expect(await screen.findByText(/Confirm Cafe Status Change/i)).toBeInTheDocument();
    expect(capturedPatchBody).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Confirm Change/i }));

    await waitFor(() => {
      expect(screen.getAllByText('Roast & Brew Flagship').length).toBeGreaterThan(0);
    });

    expect(capturedPatchBody).toEqual({
      name: 'Roast & Brew Flagship',
      description: 'Artisanal espresso bar',
      logoUrl: 'https://cdn.example.com/roast.png',
      status: 'SUSPENDED',
    });
  });

  it('4 & 5. Tenant-wide Manager views cafes, cannot create, and can update metadata without status', async () => {
    const manager = makeProfile('MANAGER', null);
    let cafe1 = makeCafe();
    let capturedPatchBody: Record<string, unknown> | null = null;

    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/auth/me')) return Promise.resolve(jsonResponse(manager));
      if (url.includes('/branches?limit=50')) {
        return Promise.resolve(
          jsonResponse({ data: [], meta: { total: 0, page: 1, limit: 50, totalPages: 1 } }),
        );
      }
      if (url.includes(`/cafes/${CAFE_1_ID}`) && init?.method === 'PATCH') {
        capturedPatchBody = JSON.parse(String(init.body));
        cafe1 = { ...cafe1, name: String(capturedPatchBody?.name ?? cafe1.name) };
        return Promise.resolve(jsonResponse(cafe1));
      }
      if (url.includes(`/cafes/${CAFE_1_ID}`) && (!init?.method || init.method === 'GET')) {
        return Promise.resolve(jsonResponse({ ...cafe1, branches: [] }));
      }
      if (url.includes('/cafes')) {
        return Promise.resolve(
          jsonResponse({
            data: [cafe1],
            meta: { total: 1, page: 1, limit: 20, totalPages: 1 },
          }),
        );
      }
      return Promise.resolve(jsonResponse({}));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderCafesPage();

    await waitFor(() => {
      expect(screen.getAllByText('Roast & Brew').length).toBeGreaterThan(0);
    });

    // Cannot create cafes
    expect(screen.queryByTestId('create-cafe-button')).not.toBeInTheDocument();

    // Can view details via GET /cafes/:cafeId
    fireEvent.click(screen.getAllByRole('button', { name: /View details for Roast & Brew/i })[0]);
    expect(await screen.findByTestId('cafe-detail-content')).toBeInTheDocument();

    // Can edit metadata, but status select is NOT exposed and status is NOT sent
    fireEvent.click(screen.getByRole('button', { name: /^Edit Cafe$/i }));
    const form = await screen.findByTestId('edit-cafe-form');
    expect(within(form).queryByLabelText(/Cafe Status/i)).not.toBeInTheDocument();

    fireEvent.change(within(form).getByLabelText(/Cafe Name/i), {
      target: { value: 'Roast & Brew Updated' },
    });
    fireEvent.submit(form);

    await waitFor(() => {
      expect(screen.getAllByText('Roast & Brew Updated').length).toBeGreaterThan(0);
    });
    expect(capturedPatchBody).toEqual({
      name: 'Roast & Brew Updated',
      description: 'Artisanal espresso bar',
      logoUrl: 'https://cdn.example.com/roast.png',
    });
    expect(capturedPatchBody).not.toHaveProperty('status');
  });

  it('6. Branch-locked Manager sees only authorized cafe in read-only mode without create or edit actions', async () => {
    const branchManager = makeProfile('MANAGER', BRANCH_1_ID);
    const cafe1 = makeCafe();

    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/auth/me')) return Promise.resolve(jsonResponse(branchManager));
      if (url.includes('/branches?limit=50')) {
        return Promise.resolve(
          jsonResponse({
            data: [
              {
                id: BRANCH_1_ID,
                tenantId: TENANT_ID,
                cafeId: CAFE_1_ID,
                name: 'Assigned Branch',
                address: 'Main St',
                latitude: null,
                longitude: null,
                geofenceRadius: 100,
                status: 'ACTIVE',
                createdAt: '2026-01-01T00:00:00.000Z',
              },
            ],
            meta: { total: 1, page: 1, limit: 50, totalPages: 1 },
          }),
        );
      }
      if (url.includes('/cafes')) {
        return Promise.resolve(
          jsonResponse({
            data: [cafe1],
            meta: { total: 1, page: 1, limit: 20, totalPages: 1 },
          }),
        );
      }
      return Promise.resolve(jsonResponse({}));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderCafesPage();

    await waitFor(() => {
      expect(screen.getAllByText('Roast & Brew').length).toBeGreaterThan(0);
    });

    expect(screen.getByTestId('branch-locked-notice')).toBeInTheDocument();
    expect(screen.queryByTestId('create-cafe-button')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Edit Roast & Brew/i })).not.toBeInTheDocument();
  });

  it('7. Cashier is denied access and redirected to /dashboard/purchases with zero cafe management calls', async () => {
    const cashier = makeProfile('CASHIER', BRANCH_1_ID);

    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/auth/me')) return Promise.resolve(jsonResponse(cashier));
      if (url.includes('/cafes?limit=50')) {
        return Promise.resolve(
          jsonResponse({ data: [], meta: { total: 0, page: 1, limit: 50, totalPages: 1 } }),
        );
      }
      return Promise.resolve(jsonResponse({}));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderCafesPage();

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith('/dashboard/purchases');
    });

    expect(screen.queryByTestId('cafe-management-page')).not.toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(([u]) => String(u).includes('/cafes?page=1')),
    ).toBe(false);
  });

  it('8. Displays backend validation errors clearly on create failure', async () => {
    const owner = makeProfile('OWNER');
    const cafe1 = makeCafe();

    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/auth/me')) return Promise.resolve(jsonResponse(owner));
      if (url.includes('/branches?limit=50')) {
        return Promise.resolve(
          jsonResponse({ data: [], meta: { total: 0, page: 1, limit: 50, totalPages: 1 } }),
        );
      }
      if (url.endsWith('/cafes') && init?.method === 'POST') {
        return Promise.resolve(
          jsonResponse(
            { message: ['amountPerPoint must not be less than 1'] },
            400,
          ),
        );
      }
      if (url.includes('/cafes')) {
        return Promise.resolve(
          jsonResponse({
            data: [cafe1],
            meta: { total: 1, page: 1, limit: 20, totalPages: 1 },
          }),
        );
      }
      return Promise.resolve(jsonResponse({}));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderCafesPage();

    await waitFor(() => {
      expect(screen.getByTestId('create-cafe-button')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId('create-cafe-button'));
    const form = await screen.findByTestId('create-cafe-form');

    fireEvent.change(within(form).getByLabelText(/Cafe Name/i), {
      target: { value: 'Bad Rule Cafe' },
    });
    fireEvent.submit(form);

    await waitFor(() => {
      expect(
        screen.getByText('amountPerPoint must not be less than 1'),
      ).toBeInTheDocument();
    });
  });

  it('9. Prevents duplicate submissions while POST /cafes is in flight', async () => {
    const owner = makeProfile('OWNER');
    const cafe1 = makeCafe();
    const createdCafe = makeCafe({ id: CAFE_2_ID, name: 'Single Submit Cafe' });

    let postCount = 0;
    let resolvePost!: (res: Response) => void;

    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/auth/me')) return Promise.resolve(jsonResponse(owner));
      if (url.includes('/branches?limit=50')) {
        return Promise.resolve(
          jsonResponse({ data: [], meta: { total: 0, page: 1, limit: 50, totalPages: 1 } }),
        );
      }
      if (url.endsWith('/cafes') && init?.method === 'POST') {
        postCount += 1;
        return new Promise<Response>((resolve) => {
          resolvePost = resolve;
        });
      }
      if (url.includes('/cafes')) {
        return Promise.resolve(
          jsonResponse({
            data: postCount > 0 ? [createdCafe, cafe1] : [cafe1],
            meta: { total: postCount > 0 ? 2 : 1, page: 1, limit: 20, totalPages: 1 },
          }),
        );
      }
      return Promise.resolve(jsonResponse({}));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderCafesPage();

    await waitFor(() => {
      expect(screen.getByTestId('create-cafe-button')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId('create-cafe-button'));
    const form = await screen.findByTestId('create-cafe-form');

    fireEvent.change(within(form).getByLabelText(/Cafe Name/i), {
      target: { value: 'Single Submit Cafe' },
    });

    // Rapidly fire submit twice
    fireEvent.submit(form);
    fireEvent.submit(form);

    expect(postCount).toBe(1);

    await act(async () => {
      resolvePost(jsonResponse(createdCafe, 201));
    });

    await waitFor(() => {
      expect(screen.queryByTestId('create-cafe-form')).not.toBeInTheDocument();
    });
    expect(postCount).toBe(1);
  });

  it('14. Handles API listing failure and recovers cleanly on retry', async () => {
    const owner = makeProfile('OWNER');
    const cafe1 = makeCafe();
    let listAttempts = 0;

    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/auth/me')) return Promise.resolve(jsonResponse(owner));
      if (url.includes('/branches?limit=50')) {
        return Promise.resolve(
          jsonResponse({ data: [], meta: { total: 0, page: 1, limit: 50, totalPages: 1 } }),
        );
      }
      if (url.includes('/cafes?page=1&limit=20')) {
        listAttempts += 1;
        if (listAttempts === 1) {
          return Promise.resolve(jsonResponse({ message: 'Internal error' }, 500));
        }
        return Promise.resolve(
          jsonResponse({
            data: [cafe1],
            meta: { total: 1, page: 1, limit: 20, totalPages: 1 },
          }),
        );
      }
      if (url.includes('/cafes?limit=50')) {
        return Promise.resolve(
          jsonResponse({
            data: [cafe1],
            meta: { total: 1, page: 1, limit: 50, totalPages: 1 },
          }),
        );
      }
      return Promise.resolve(jsonResponse({}));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderCafesPage();

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Retry/i }));

    await waitFor(() => {
      expect(screen.getAllByText('Roast & Brew').length).toBeGreaterThan(0);
    });
    expect(listAttempts).toBe(2);
  });

  it('AUD-6.2.4-M3(C) & L1. Successful mutation + failed context refresh shows success AND non-blocking warning without corrupting context', async () => {
    const owner = makeProfile('OWNER');
    const cafe1 = makeCafe();
    const createdCafe = makeCafe({
      id: CAFE_2_ID,
      publicCode: 'cf_created_ok',
      name: 'Created But Refresh Fails',
    });

    let authRefreshCalls = 0;

    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/auth/me')) return Promise.resolve(jsonResponse(owner));
      if (url.includes('/branches?limit=50')) {
        return Promise.resolve(
          jsonResponse({ data: [], meta: { total: 0, page: 1, limit: 50, totalPages: 1 } }),
        );
      }
      if (url.endsWith('/cafes') && init?.method === 'POST') {
        return Promise.resolve(jsonResponse(createdCafe, 201));
      }
      if (url.includes('/cafes?limit=50')) {
        authRefreshCalls += 1;
        if (authRefreshCalls === 1) {
          return Promise.resolve(
            jsonResponse({
              data: [cafe1],
              meta: { total: 1, page: 1, limit: 50, totalPages: 1 },
            }),
          );
        }
        // Subsequent refreshCafes() fails with 500
        return Promise.resolve(jsonResponse({ message: 'Refresh unavailable' }, 500));
      }
      if (url.includes('/cafes?page=1&limit=20')) {
        return Promise.resolve(
          jsonResponse({
            data: authRefreshCalls > 1 ? [createdCafe, cafe1] : [cafe1],
            meta: { total: authRefreshCalls > 1 ? 2 : 1, page: 1, limit: 20, totalPages: 1 },
          }),
        );
      }
      return Promise.resolve(jsonResponse({}));
    });
    vi.stubGlobal('fetch', fetchMock);

    let authCtx!: ReturnType<typeof useAuth>;
    renderCafesPage((ctx) => (authCtx = ctx));

    await waitFor(() => {
      expect(screen.getAllByText('Roast & Brew').length).toBeGreaterThan(0);
      expect(authCtx.selectedCafeId).toBe(CAFE_1_ID);
    });

    fireEvent.click(screen.getByTestId('create-cafe-button'));
    const form = await screen.findByTestId('create-cafe-form');
    fireEvent.change(within(form).getByLabelText(/Cafe Name/i), {
      target: { value: 'Created But Refresh Fails' },
    });
    fireEvent.submit(form);

    // Must show BOTH mutation success toast AND separate non-blocking refresh warning toast
    await waitFor(() => {
      expect(screen.getByText('Cafe created successfully')).toBeInTheDocument();
      expect(screen.getByText('Cafe context refresh failed')).toBeInTheDocument();
    });

    // Existing AuthProvider context must remain intact (not wiped or corrupted)
    expect(authCtx.selectedCafeId).toBe(CAFE_1_ID);
    expect(authCtx.cafes.map((c) => c.id)).toEqual([CAFE_1_ID]);
  });

  it('AUD-6.2.4-L1. Mutation failure preserves form state and emits no success or refresh-warning toast', async () => {
    const owner = makeProfile('OWNER');
    const cafe1 = makeCafe();

    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/auth/me')) return Promise.resolve(jsonResponse(owner));
      if (url.includes('/branches?limit=50')) {
        return Promise.resolve(
          jsonResponse({ data: [], meta: { total: 0, page: 1, limit: 50, totalPages: 1 } }),
        );
      }
      if (url.endsWith('/cafes') && init?.method === 'POST') {
        return Promise.resolve(jsonResponse({ message: 'Conflict' }, 409));
      }
      if (url.includes('/cafes')) {
        return Promise.resolve(
          jsonResponse({
            data: [cafe1],
            meta: { total: 1, page: 1, limit: 20, totalPages: 1 },
          }),
        );
      }
      return Promise.resolve(jsonResponse({}));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderCafesPage();

    await waitFor(() => {
      expect(screen.getByTestId('create-cafe-button')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId('create-cafe-button'));
    const form = await screen.findByTestId('create-cafe-form');
    const nameInput = within(form).getByLabelText(/Cafe Name/i) as HTMLInputElement;
    fireEvent.change(nameInput, { target: { value: 'Preserved Input Name' } });
    fireEvent.submit(form);

    await waitFor(() => {
      expect(screen.getByText('Conflict')).toBeInTheDocument();
    });

    // Form value is preserved and no misleading success/warning toasts appear
    expect(nameInput.value).toBe('Preserved Input Name');
    expect(screen.queryByText('Cafe created successfully')).not.toBeInTheDocument();
    expect(screen.queryByText('Cafe context refresh failed')).not.toBeInTheDocument();
  });

  it('AUD-6.2.4-M3(D). Cafe detail drawer ignores stale Cafe A response after switching to Cafe B or closing', async () => {
    const owner = makeProfile('OWNER');
    const cafe1 = makeCafe({
      id: CAFE_1_ID,
      name: 'Cafe Alpha',
      description: 'Alpha secret detail',
    });
    const cafe2 = makeCafe({
      id: CAFE_2_ID,
      publicCode: 'cf_beta_002',
      name: 'Cafe Beta',
      description: 'Beta fresh detail',
    });

    let resolveCafe1Detail!: (res: Response) => void;
    const cafe1DetailPromise = new Promise<Response>((resolve) => {
      resolveCafe1Detail = resolve;
    });

    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/auth/me')) return Promise.resolve(jsonResponse(owner));
      if (url.includes('/branches?limit=50')) {
        return Promise.resolve(
          jsonResponse({ data: [], meta: { total: 0, page: 1, limit: 50, totalPages: 1 } }),
        );
      }
      if (url.endsWith(`/cafes/${CAFE_1_ID}`)) {
        return cafe1DetailPromise;
      }
      if (url.endsWith(`/cafes/${CAFE_2_ID}`)) {
        return Promise.resolve(jsonResponse({ ...cafe2, branches: [] }));
      }
      if (url.includes('/cafes')) {
        return Promise.resolve(
          jsonResponse({
            data: [cafe1, cafe2],
            meta: { total: 2, page: 1, limit: 20, totalPages: 1 },
          }),
        );
      }
      return Promise.resolve(jsonResponse({}));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderCafesPage();

    await waitFor(() => {
      expect(screen.getAllByText('Cafe Alpha').length).toBeGreaterThan(0);
      expect(screen.getAllByText('Cafe Beta').length).toBeGreaterThan(0);
    });

    // 1. Open Cafe Alpha details (held unresolved)
    fireEvent.click(screen.getAllByRole('button', { name: /View details for Cafe Alpha/i })[0]);
    expect(screen.getByText('Cafe Details')).toBeInTheDocument();

    // 2. Close drawer and open Cafe Beta details
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.click(screen.getAllByRole('button', { name: /View details for Cafe Beta/i })[0]);

    await waitFor(() => {
      const detail = screen.getByTestId('cafe-detail-content');
      expect(within(detail).getByText('Cafe Beta')).toBeInTheDocument();
      expect(within(detail).getByText('Beta fresh detail')).toBeInTheDocument();
    });

    // 3. Resolve stale Cafe Alpha response AFTER Cafe Beta is already displayed
    await act(async () => {
      resolveCafe1Detail(jsonResponse({ ...cafe1, branches: [] }));
    });

    // 4. Stale Cafe Alpha details must NEVER overwrite Cafe Beta details
    const detail = screen.getByTestId('cafe-detail-content');
    expect(within(detail).getByText('Cafe Beta')).toBeInTheDocument();
    expect(within(detail).getByText('Beta fresh detail')).toBeInTheDocument();
    expect(within(detail).queryByText('Alpha secret detail')).not.toBeInTheDocument();
  });
});
