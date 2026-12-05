import React from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DashboardOverviewPage from '@/app/dashboard/page';
import { OwnerOverviewDashboard } from '@/components/dashboard/owner-overview-dashboard';
import { OwnerRecentActivity } from '@/components/dashboard/owner-recent-activity';
import {
  extractAllowedActivityMetadata,
  formatMonetaryAmount,
} from '@/lib/format-utils';
import { AppPreferencesProvider } from '@/providers/app-provider';
import {
  clearStoredSession,
  resetSessionExpiredFlag,
  setStoredTenantId,
} from '@/services/api';
import type { CafeItem, TenantMembershipSummary, UserProfile } from '@/types/api';
import type { OwnerOverviewResponse } from '@/types/dashboard';

const TENANT_UUID = '11111111-1111-4111-8111-111111111111';
const CAFE_A_UUID = '22222222-2222-4222-8222-222222222222';
const CAFE_B_UUID = '33333333-3333-4333-8333-333333333333';
const BRANCH_UUID = '44444444-4444-4444-8444-444444444444';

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

const CAFES: CafeItem[] = [
  {
    id: CAFE_A_UUID,
    tenantId: TENANT_UUID,
    name: 'Roast Cairo',
    description: null,
    logoUrl: null,
    status: 'ACTIVE',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: CAFE_B_UUID,
    tenantId: TENANT_UUID,
    name: 'Bean Riyadh',
    description: null,
    logoUrl: null,
    status: 'ACTIVE',
    createdAt: '2026-01-02T00:00:00.000Z',
  },
];

function makeTenantMembership(
  role: 'OWNER' | 'MANAGER' | 'CASHIER',
  branchId: string | null = null,
): TenantMembershipSummary {
  return {
    tenantId: TENANT_UUID,
    role,
    status: 'ACTIVE',
    branchId,
    tenant: {
      id: TENANT_UUID,
      name: 'Artisan Coffee Group',
      slug: 'artisan-coffee',
      status: 'ACTIVE',
    },
  };
}

function makeUser(
  role: 'OWNER' | 'MANAGER' | 'CASHIER',
  platformRole: 'USER' | 'SUPER_ADMIN' = 'USER',
): UserProfile {
  return {
    id: `u-${role.toLowerCase()}`,
    fullName: `Test ${role}`,
    email: `${role.toLowerCase()}@example.com`,
    phone: null,
    status: 'ACTIVE',
    platformRole,
    tenantMemberships:
      platformRole === 'SUPER_ADMIN' ? [] : [makeTenantMembership(role)],
  };
}

function makeAuthState(overrides: Record<string, unknown> = {}) {
  const membership = makeTenantMembership('OWNER');
  const user = makeUser('OWNER');
  return {
    user,
    loading: false,
    sessionExpired: false,
    activeMemberships: [membership],
    activeTenantId: TENANT_UUID,
    activeTenant: membership,
    cafes: CAFES,
    selectedCafeId: null,
    activeCafe: CAFES[0],
    branches: [],
    activeBranchId: null,
    assignedBranchId: null,
    effectiveRole: 'OWNER',
    isPlatformAdmin: false,
    isOwner: true,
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

function makeOverviewResponse(
  overrides: Partial<OwnerOverviewResponse> = {},
): OwnerOverviewResponse {
  return {
    scope: {
      tenantId: TENANT_UUID,
      cafeId: null,
    },
    metrics: {
      totalCafes: 2,
      totalBranches: 5,
      totalCustomers: 340,
      activeLoyaltyPrograms: 2,
      totalPointsIssued: 12500,
      totalPointsRedeemed: 4200,
      totalActiveRewards: 7,
      totalPurchases: 890,
      totalRevenue: '99999.99',
      totalRefunds: 12,
      totalRefundedAmount: '450.50',
    },
    recentActivity: [
      {
        id: 'act-1',
        action: 'CAFE_UPDATED',
        entityType: 'CAFE',
        entityId: CAFE_A_UUID,
        actorRole: 'OWNER',
        status: 'ACTIVE',
        createdAt: '2026-12-01T10:30:00.000Z',
        actor: {
          id: 'u-owner',
          fullName: 'Sara Owner',
        },
      },
    ],
    recentPurchases: [
      {
        id: 'pur-1',
        cafeId: CAFE_A_UUID,
        branchId: BRANCH_UUID,
        amount: '1250.50',
        currency: 'EGP',
        pointsEarned: 125,
        status: 'COMPLETED',
        createdAt: '2026-12-01T11:00:00.000Z',
        branch: { id: BRANCH_UUID, name: 'Maadi Branch' },
        customer: { id: 'cust-1', fullName: 'Ahmed Hassan' },
      },
      {
        id: 'pur-2',
        cafeId: CAFE_B_UUID,
        branchId: BRANCH_UUID,
        amount: '45.00',
        currency: 'SAR',
        pointsEarned: 4,
        status: 'COMPLETED',
        createdAt: '2026-12-01T11:15:00.000Z',
        branch: { id: BRANCH_UUID, name: 'Olaya Branch' },
        customer: { id: 'cust-2', fullName: 'Mona Ali' },
      },
    ],
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function renderWithPreferences(
  ui: React.ReactElement,
  locale: 'ar' | 'en' = 'en',
  theme: 'light' | 'dark' = 'light',
) {
  localStorage.setItem('cl_locale', locale);
  localStorage.setItem('cl_theme', theme);
  return render(<AppPreferencesProvider>{ui}</AppPreferencesProvider>);
}

describe('Phase 6.2.2 — Owner Dashboard Overview', () => {
  beforeEach(() => {
    clearStoredSession();
    resetSessionExpiredFlag();
    setStoredTenantId(TENANT_UUID);
    replaceMock.mockReset();
    mockedPathname = '/dashboard';
    mockedAuthState = makeAuthState();
    localStorage.clear();
    document.documentElement.classList.remove('dark');
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('1. allows OWNER to access /dashboard and renders verified KPI cards, purchases, and activity', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse(makeOverviewResponse()));
    vi.stubGlobal('fetch', fetchMock);

    renderWithPreferences(<DashboardOverviewPage />, 'en');

    await waitFor(() => {
      expect(screen.getByTestId('owner-overview-kpis')).toBeInTheDocument();
    });

    const kpis = screen.getByTestId('owner-overview-kpis');
    expect(within(kpis).getByText('Total Cafes')).toBeInTheDocument();
    expect(within(kpis).getByText('Total Branches')).toBeInTheDocument();
    expect(within(kpis).getByText('Total Customers')).toBeInTheDocument();
    expect(within(kpis).getByText('Active Loyalty Programs')).toBeInTheDocument();
    expect(within(kpis).getByText('Total Points Issued')).toBeInTheDocument();
    expect(within(kpis).getByText('Total Points Redeemed')).toBeInTheDocument();
    expect(within(kpis).getByText('Active Rewards')).toBeInTheDocument();
    expect(within(kpis).getByText('Total Purchases')).toBeInTheDocument();
    expect(within(kpis).getByText('12,500')).toBeInTheDocument();
    expect(within(kpis).getByText('4,200')).toBeInTheDocument();
    expect(within(kpis).getByText('12 refunded')).toBeInTheDocument();

    // Recent purchases & activity rendered
    expect(screen.getByText('Ahmed Hassan')).toBeInTheDocument();
    expect(screen.getByText('Sara Owner (OWNER)')).toBeInTheDocument();
  });

  it('2. blocks MANAGER from accessing /dashboard and fires zero overview API calls', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const managerMembership = makeTenantMembership('MANAGER', BRANCH_UUID);
    mockedAuthState = makeAuthState({
      user: makeUser('MANAGER'),
      activeMemberships: [managerMembership],
      activeTenant: managerMembership,
      effectiveRole: 'BRANCH_MANAGER',
      isOwner: false,
      isManager: true,
      isBranchLocked: true,
      assignedBranchId: BRANCH_UUID,
    });

    renderWithPreferences(<DashboardOverviewPage />, 'en');

    expect(screen.queryByTestId('owner-overview-page')).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith('/manager');
    });
  });

  it('3. blocks CASHIER from accessing /dashboard and fires zero overview API calls', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const cashierMembership = makeTenantMembership('CASHIER');
    mockedAuthState = makeAuthState({
      user: makeUser('CASHIER'),
      activeMemberships: [cashierMembership],
      activeTenant: cashierMembership,
      effectiveRole: 'CASHIER',
      isOwner: false,
      isCashier: true,
    });

    renderWithPreferences(<DashboardOverviewPage />, 'en');

    expect(screen.queryByTestId('owner-overview-page')).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith('/dashboard/purchases');
    });
  });

  it('4 & 5. omits cafeId for All Cafes and sends valid UUID when an individual Cafe is selected (resetting branch filter)', async () => {
    const user = userEvent.setup();
    const setActiveBranchIdMock = vi.fn();
    mockedAuthState = makeAuthState({
      setActiveBranchId: setActiveBranchIdMock,
    });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(makeOverviewResponse()))
      .mockResolvedValueOnce(
        jsonResponse(
          makeOverviewResponse({
            scope: { tenantId: TENANT_UUID, cafeId: CAFE_A_UUID },
            metrics: {
              ...makeOverviewResponse().metrics,
              totalCafes: 1,
              totalBranches: 2,
            },
          }),
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    renderWithPreferences(<OwnerOverviewDashboard />, 'en');

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    // All Cafes omits cafeId completely
    const [firstUrl, firstInit] = fetchMock.mock.calls[0];
    expect(firstUrl).toMatch(/\/dashboard\/overview$/);
    expect(firstUrl).not.toContain('cafeId');
    expect((firstInit.headers as Record<string, string>)['X-Tenant-Id']).toBe(
      TENANT_UUID,
    );
    expect(screen.getByTestId('active-scope-indicator')).toHaveTextContent(
      'All Cafes',
    );

    // Select Roast Cairo
    const select = screen.getByLabelText('Cafe scope');
    await user.selectOptions(select, CAFE_A_UUID);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    const [secondUrl] = fetchMock.mock.calls[1];
    expect(secondUrl).toContain(`/dashboard/overview?cafeId=${CAFE_A_UUID}`);
    expect(setActiveBranchIdMock).toHaveBeenCalledWith(null);
    expect(screen.getByTestId('active-scope-indicator')).toHaveTextContent(
      'Roast Cairo',
    );
  });

  it('6. rejects an explicitly supplied invalid Cafe UUID and never sends an All-Cafes request', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    renderWithPreferences(
      <OwnerOverviewDashboard initialCafeId="not-a-valid-uuid" />,
      'en',
    );

    expect(screen.getByRole('alert')).toHaveTextContent(
      /selected cafe identifier is invalid/i,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('7. clears previous scope data and ignores late stale responses when switching Cafe scope', async () => {
    let resolveCafeA!: (res: Response) => void;
    let resolveCafeB!: (res: Response) => void;

    const fetchMock = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            resolveCafeA = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            resolveCafeB = resolve;
          }),
      );
    vi.stubGlobal('fetch', fetchMock);

    const { rerender } = renderWithPreferences(
      <OwnerOverviewDashboard initialCafeId={CAFE_A_UUID} />,
      'en',
    );

    expect(screen.getByTestId('owner-overview-loading')).toBeInTheDocument();

    // Switch scope to Cafe B before Cafe A resolves
    rerender(
      <AppPreferencesProvider>
        <OwnerOverviewDashboard initialCafeId={CAFE_B_UUID} />
      </AppPreferencesProvider>,
    );

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toContain(`cafeId=${CAFE_A_UUID}`);
    expect(fetchMock.mock.calls[1][0]).toContain(`cafeId=${CAFE_B_UUID}`);

    // Newer Cafe B request resolves first
    await act(async () => {
      resolveCafeB(
        jsonResponse(
          makeOverviewResponse({
            scope: { tenantId: TENANT_UUID, cafeId: CAFE_B_UUID },
            recentPurchases: [
              {
                id: 'pur-fresh-b',
                cafeId: CAFE_B_UUID,
                branchId: BRANCH_UUID,
                amount: '88.00',
                currency: 'SAR',
                pointsEarned: 8,
                status: 'COMPLETED',
                createdAt: '2026-12-02T09:00:00.000Z',
                branch: { id: BRANCH_UUID, name: 'Riyadh Fresh' },
                customer: { id: 'cust-b', fullName: 'Fresh Cafe B Customer' },
              },
            ],
          }),
        ),
      );
    });

    await waitFor(() => {
      expect(screen.getByText('Fresh Cafe B Customer')).toBeInTheDocument();
    });

    // Older Cafe A request resolves late — MUST be ignored
    await act(async () => {
      resolveCafeA(
        jsonResponse(
          makeOverviewResponse({
            scope: { tenantId: TENANT_UUID, cafeId: CAFE_A_UUID },
            recentPurchases: [
              {
                id: 'pur-stale-a',
                cafeId: CAFE_A_UUID,
                branchId: BRANCH_UUID,
                amount: '10.00',
                currency: 'EGP',
                pointsEarned: 1,
                status: 'COMPLETED',
                createdAt: '2026-12-01T09:00:00.000Z',
                branch: { id: BRANCH_UUID, name: 'Stale Branch' },
                customer: { id: 'cust-stale', fullName: 'Stale Cafe A Customer' },
              },
            ],
          }),
        ),
      );
    });

    await new Promise((r) => setTimeout(r, 25));
    expect(screen.getByText('Fresh Cafe B Customer')).toBeInTheDocument();
    expect(screen.queryByText('Stale Cafe A Customer')).not.toBeInTheDocument();
  });

  it('preserves SUPER_ADMIN tenant-context behavior when no tenant is selected', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    mockedAuthState = makeAuthState({
      user: makeUser('OWNER', 'SUPER_ADMIN'),
      activeMemberships: [],
      activeTenantId: null,
      activeTenant: null,
      cafes: [],
      activeCafe: null,
      effectiveRole: 'SUPER_ADMIN',
      isPlatformAdmin: true,
      isOwner: false,
    });

    renderWithPreferences(<DashboardOverviewPage />, 'en');

    expect(screen.getByText('No Organization Selected')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('8. displays API error state and recovers cleanly on Retry', async () => {
    const user = userEvent.setup();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ message: 'Overview service unavailable' }, 500),
      )
      .mockResolvedValueOnce(jsonResponse(makeOverviewResponse()));
    vi.stubGlobal('fetch', fetchMock);

    renderWithPreferences(<OwnerOverviewDashboard />, 'en');

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        /Server error occurred/i,
      );
    });

    await user.click(screen.getByRole('button', { name: /Retry/i }));

    await waitFor(() => {
      expect(screen.getByTestId('owner-overview-kpis')).toBeInTheDocument();
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('9. renders clean empty states when recentActivity and recentPurchases are empty', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(
        makeOverviewResponse({
          recentActivity: [],
          recentPurchases: [],
        }),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    renderWithPreferences(<OwnerOverviewDashboard />, 'en');

    await waitFor(() => {
      expect(screen.getByTestId('owner-overview-kpis')).toBeInTheDocument();
    });

    expect(screen.getByText('No purchases recorded yet')).toBeInTheDocument();
    expect(screen.getByText('No recent activity yet')).toBeInTheDocument();
  });

  it('10. handles missing actors/optional fields safely and applies strict metadata allowlist (never raw JSON)', () => {
    const extracted = extractAllowedActivityMetadata({
      cafeName: 'Roast Cairo',
      status: 'ACTIVE',
      secretToken: 'should-never-render',
      nestedObject: { leaked: true },
      ipAddress: '10.0.0.1',
    });

    expect(extracted.map((e) => e.key)).toEqual(['cafeName', 'status']);

    renderWithPreferences(
      <OwnerRecentActivity
        items={[
          {
            id: 'act-missing',
            action: 'SYSTEM_SYNC',
            entityType: null,
            entityId: null,
            actorRole: null,
            status: 'COMPLETED',
            createdAt: '',
            actor: null,
            metadata: {
              branchName: 'Zamalek',
              secretToken: 'TOP_SECRET_TOKEN',
              rawPayload: { foo: 'bar' },
            },
          },
        ]}
      />,
      'en',
    );

    expect(screen.getByText('System')).toBeInTheDocument();
    expect(screen.getByText('Zamalek')).toBeInTheDocument();
    expect(screen.queryByText(/TOP_SECRET_TOKEN/)).not.toBeInTheDocument();
    expect(screen.queryByText(/rawPayload/)).not.toBeInTheDocument();
    expect(screen.queryByText(/\{"foo"/)).not.toBeInTheDocument();
  });

  it('11. enforces currency safety: hides unverified mixed-currency aggregates and displays exact per-purchase currencies', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse(makeOverviewResponse()));
    vi.stubGlobal('fetch', fetchMock);

    renderWithPreferences(<OwnerOverviewDashboard />, 'en');

    await waitFor(() => {
      expect(screen.getByTestId('owner-overview-kpis')).toBeInTheDocument();
    });

    // Aggregate revenue (99999.99) and refunded amount (450.50) MUST NOT be displayed
    expect(screen.queryByText(/99,999\.99|99999\.99/)).not.toBeInTheDocument();
    expect(screen.queryByText(/450\.50/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Total Revenue/i)).not.toBeInTheDocument();

    // Individual purchases display their actual currencies without floating-point drift
    const purchasesSection = screen.getByTestId('owner-recent-purchases');
    expect(within(purchasesSection).getByText('1,250.50 EGP')).toBeInTheDocument();
    expect(within(purchasesSection).getByText('45.00 SAR')).toBeInTheDocument();

    // Verify pure decimal formatter handles large exact decimals without float drift
    expect(formatMonetaryAmount('9007199254740993.45', 'egp')).toBe(
      '9,007,199,254,740,993.45 EGP',
    );
  });

  it('12. supports Arabic RTL and dark theme cleanly', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse(makeOverviewResponse()));
    vi.stubGlobal('fetch', fetchMock);

    renderWithPreferences(<OwnerOverviewDashboard />, 'ar', 'dark');

    await waitFor(() => {
      expect(screen.getByTestId('owner-overview-kpis')).toBeInTheDocument();
    });

    expect(document.documentElement.dir).toBe('rtl');
    expect(document.documentElement.lang).toBe('ar');
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    expect(screen.getByText('نظرة عامة على الأعمال')).toBeInTheDocument();
    expect(screen.getByText('إجمالي الكافيهات')).toBeInTheDocument();
    expect(screen.getByText('أحدث المشتريات')).toBeInTheDocument();
    expect(screen.getByText('أحدث النشاطات')).toBeInTheDocument();
  });
});
