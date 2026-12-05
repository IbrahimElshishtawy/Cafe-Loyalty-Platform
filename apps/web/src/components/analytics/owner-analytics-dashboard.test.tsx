import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DashboardAnalyticsPage from '@/app/dashboard/analytics/page';
import { OwnerAnalyticsDashboard } from '@/components/analytics/owner-analytics-dashboard';
import { validateDateRange } from '@/components/ui/date-range-filter';
import { AppPreferencesProvider, useAppPreferences } from '@/providers/app-provider';
import {
  clearStoredSession,
  resetSessionExpiredFlag,
  setStoredTenantId,
} from '@/services/api';
import type { CafeItem, TenantMembershipSummary, UserProfile } from '@/types/api';
import type { OwnerAnalyticsResponse } from '@/types/dashboard';

const TENANT_UUID = '11111111-1111-4111-8111-111111111111';
const CAFE_A_UUID = '22222222-2222-4222-8222-222222222222';
const CAFE_B_UUID = '33333333-3333-4333-8333-333333333333';
const BRANCH_A1_UUID = '44444444-4444-4444-8444-444444444444';
const BRANCH_B1_UUID = '55555555-5555-4555-8555-555555555555';
const PROGRAM_1_UUID = '66666666-6666-4666-8666-666666666666';

const replaceMock = vi.fn();
let mockedPathname = '/dashboard/analytics';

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

function makeAnalyticsResponse(
  overrides: Partial<OwnerAnalyticsResponse> = {},
): OwnerAnalyticsResponse {
  return {
    scope: {
      tenantId: TENANT_UUID,
      cafeId: null,
      branchId: null,
    },
    range: {
      period: 'daily',
      granularity: 'day',
      timezone: 'UTC',
      fromDate: '2026-11-06',
      toDate: '2026-12-05',
      startUtc: '2026-11-06T00:00:00.000Z',
      endUtc: '2026-12-06T00:00:00.000Z',
    },
    summary: {
      completedPurchases: 412,
      refundedPurchases: 7,
      totalRevenue: '98765.43',
      totalRefundedAmount: '432.10',
      newCustomers: 89,
      pointsEarned: 15400,
      pointsRedeemed: 6200,
      rewardRedemptions: 31,
    },
    purchaseTrends: [
      {
        bucket: '2026-12-01',
        completedPurchases: 20,
        refundedPurchases: 1,
        revenue: '2450.55',
        refundedAmount: '120.25',
        pointsEarned: 245,
      },
      {
        bucket: '2026-12-02',
        completedPurchases: 25,
        refundedPurchases: 0,
        revenue: '3100.00',
        refundedAmount: '0.00',
        pointsEarned: 310,
      },
    ],
    customerGrowth: [
      { bucket: '2026-12-01', newCustomers: 12 },
      { bucket: '2026-12-02', newCustomers: 18 },
    ],
    pointsTrends: [
      {
        bucket: '2026-12-01',
        pointsEarned: 1200,
        pointsRedeemed: 400,
        pointsExpired: 50,
        pointsRefunded: 20,
      },
    ],
    rewardRedemptionTrends: [
      { bucket: '2026-12-01', redemptionsCount: 5, pointsSpent: 500 },
    ],
    branchPerformance: [
      {
        branchId: BRANCH_A1_UUID,
        branchName: 'Maadi Flagship',
        cafeId: CAFE_A_UUID,
        cafeName: 'Roast Cairo',
        status: 'ACTIVE',
        completedPurchases: 210,
        revenue: '54321.11',
        pointsEarned: 8000,
        refunds: 3,
        rewardRedemptions: 18,
        pointsRedeemed: 3600,
        confirmedVisits: 145,
      },
      {
        branchId: BRANCH_B1_UUID,
        branchName: 'Olaya Roastery',
        cafeId: CAFE_B_UUID,
        cafeName: 'Bean Riyadh',
        status: 'ACTIVE',
        completedPurchases: 202,
        revenue: '44444.32',
        pointsEarned: 7400,
        refunds: 4,
        rewardRedemptions: 13,
        pointsRedeemed: 2600,
        confirmedVisits: 120,
      },
    ],
    loyaltyProgramPerformance: [
      {
        programId: PROGRAM_1_UUID,
        name: 'Gold Beans Club',
        type: 'POINTS_BASED',
        status: 'ACTIVE',
        cafeId: CAFE_A_UUID,
        cafeName: 'Roast Cairo',
        qualifyingPurchases: 310,
        revenue: '77777.77',
        pointsEarned: 12000,
      },
    ],
    ...overrides,
  };
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function renderWithProviders(ui: React.ReactElement) {
  return render(<AppPreferencesProvider>{ui}</AppPreferencesProvider>);
}

describe('Phase 6.2.3 — Owner Analytics Dashboard (/dashboard/analytics)', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('cl_locale', 'en');
    document.documentElement.classList.remove('dark');
    document.documentElement.dir = 'ltr';
    document.documentElement.lang = 'en';
    clearStoredSession();
    resetSessionExpiredFlag();
    setStoredTenantId(TENANT_UUID);
    replaceMock.mockReset();
    mockedPathname = '/dashboard/analytics';
    mockedAuthState = makeAuthState();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('1. authorizes OWNER and loads GET /dashboard/analytics with All Cafes & all 6 charts', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse(makeAnalyticsResponse()));
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<DashboardAnalyticsPage />);

    await waitFor(() => {
      expect(screen.getByTestId('owner-analytics-summary')).toBeInTheDocument();
    });

    // Only GET /dashboard/analytics is called
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [rawUrl, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const url = new URL(rawUrl, 'http://localhost');
    expect(url.pathname).toBe('/api/v1/dashboard/analytics');
    expect(url.searchParams.get('period')).toBe('daily');
    expect(url.searchParams.has('cafeId')).toBe(false);
    expect(url.searchParams.has('branchId')).toBe(false);
    expect(url.searchParams.has('from')).toBe(false);
    expect(url.searchParams.has('to')).toBe(false);
    expect(url.searchParams.get('timezone')).toBeTruthy();
    expect((init.headers as Record<string, string>)['X-Tenant-Id']).toBe(
      TENANT_UUID,
    );

    // Exact summary counts rendered
    expect(
      within(screen.getByTestId('summary-card-completedPurchases')).getByText(
        '412',
      ),
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId('summary-card-newCustomers')).getByText('89'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId('summary-card-pointsEarned')).getByText(
        '15,400',
      ),
    ).toBeInTheDocument();

    // All 6 charts render with ResponsiveContainer wrappers
    expect(screen.getByTestId('chart-purchase-trends')).toBeInTheDocument();
    expect(screen.getByTestId('chart-customer-growth')).toBeInTheDocument();
    expect(screen.getByTestId('chart-points-trends')).toBeInTheDocument();
    expect(screen.getByTestId('chart-redemption-trends')).toBeInTheDocument();
    expect(screen.getByTestId('chart-branch-performance')).toBeInTheDocument();
    expect(
      screen.getByTestId('chart-loyalty-program-performance'),
    ).toBeInTheDocument();
  });

  it('2. denies MANAGER and CASHIER access without firing any analytics API calls', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    // MANAGER denied
    const mgrMembership = makeTenantMembership('MANAGER', BRANCH_A1_UUID);
    mockedAuthState = makeAuthState({
      user: makeUser('MANAGER'),
      activeMemberships: [mgrMembership],
      activeTenant: mgrMembership,
      effectiveRole: 'BRANCH_MANAGER',
      isOwner: false,
      isManager: true,
      isBranchLocked: true,
      assignedBranchId: BRANCH_A1_UUID,
    });

    const { unmount } = renderWithProviders(<DashboardAnalyticsPage />);
    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith('/manager');
    });
    expect(screen.queryByTestId('owner-analytics-page')).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    unmount();

    // CASHIER denied
    replaceMock.mockReset();
    const cashierMembership = makeTenantMembership('CASHIER', BRANCH_A1_UUID);
    mockedAuthState = makeAuthState({
      user: makeUser('CASHIER'),
      activeMemberships: [cashierMembership],
      activeTenant: cashierMembership,
      effectiveRole: 'CASHIER',
      isOwner: false,
      isCashier: true,
    });

    renderWithProviders(<DashboardAnalyticsPage />);
    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith('/dashboard/purchases');
    });
    expect(screen.queryByTestId('owner-analytics-page')).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('3. serializes daily, weekly, monthly, and valid custom periods accurately', async () => {
    const user = userEvent.setup();
    const fetchMock = vi
      .fn()
      .mockImplementation(() => Promise.resolve(jsonResponse(makeAnalyticsResponse())));
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<OwnerAnalyticsDashboard initialTimezone="UTC" />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(new URL(fetchMock.mock.calls[0][0], 'http://localhost').search).toBe(
      '?period=daily&timezone=UTC',
    );

    // Weekly
    await user.click(screen.getByRole('button', { name: 'Weekly' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(new URL(fetchMock.mock.calls[1][0], 'http://localhost').search).toBe(
      '?period=weekly&timezone=UTC',
    );

    // Monthly
    await user.click(screen.getByRole('button', { name: 'Monthly' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    expect(new URL(fetchMock.mock.calls[2][0], 'http://localhost').search).toBe(
      '?period=monthly&timezone=UTC',
    );

    // Custom (initially missing bounds -> must NOT fire request)
    await user.click(screen.getByRole('button', { name: 'Custom' }));
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(3);

    // Fill valid custom dates
    fireEvent.change(screen.getByLabelText('From date'), {
      target: { value: '2026-11-01' },
    });
    fireEvent.change(screen.getByLabelText('To date'), {
      target: { value: '2026-11-30' },
    });

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4));
    const customUrl = new URL(fetchMock.mock.calls[3][0], 'http://localhost');
    expect(customUrl.searchParams.get('period')).toBe('custom');
    expect(customUrl.searchParams.get('from')).toBe('2026-11-01');
    expect(customUrl.searchParams.get('to')).toBe('2026-11-30');
    expect(customUrl.searchParams.get('timezone')).toBe('UTC');
  });

  it('4 & 8. handles All Cafes omission and resets Branch selection when Cafe changes', async () => {
    const user = userEvent.setup();
    const setActiveBranchIdMock = vi.fn();
    mockedAuthState = makeAuthState({ setActiveBranchId: setActiveBranchIdMock });

    const fetchMock = vi.fn().mockImplementation((rawUrl: string) => {
      const url = new URL(rawUrl, 'http://localhost');
      const cafeId = url.searchParams.get('cafeId');
      const branchId = url.searchParams.get('branchId');
      const allBranches = makeAnalyticsResponse().branchPerformance;
      const scopedBranches = allBranches.filter(
        (b) =>
          (!cafeId || b.cafeId === cafeId) &&
          (!branchId || b.branchId === branchId),
      );
      return Promise.resolve(
        jsonResponse(
          makeAnalyticsResponse({
            scope: { tenantId: TENANT_UUID, cafeId, branchId },
            branchPerformance: scopedBranches,
          }),
        ),
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<OwnerAnalyticsDashboard initialTimezone="UTC" />);

    await waitFor(() => {
      expect(screen.getByLabelText('Filter by branch')).toBeInTheDocument();
    });

    // Select Cafe A
    await user.selectOptions(screen.getByLabelText('Filter by cafe'), CAFE_A_UUID);
    await waitFor(() => {
      const lastUrl = new URL(
        fetchMock.mock.calls[fetchMock.mock.calls.length - 1][0],
        'http://localhost',
      );
      expect(lastUrl.searchParams.get('cafeId')).toBe(CAFE_A_UUID);
      expect(lastUrl.searchParams.has('branchId')).toBe(false);
    });

    // Wait for Cafe A's verified branch to appear and select it
    await waitFor(() => {
      expect(
        screen.getByRole('option', { name: 'Maadi Flagship' }),
      ).toBeInTheDocument();
    });
    await user.selectOptions(
      screen.getByLabelText('Filter by branch'),
      BRANCH_A1_UUID,
    );
    await waitFor(() => {
      const lastUrl = new URL(
        fetchMock.mock.calls[fetchMock.mock.calls.length - 1][0],
        'http://localhost',
      );
      expect(lastUrl.searchParams.get('cafeId')).toBe(CAFE_A_UUID);
      expect(lastUrl.searchParams.get('branchId')).toBe(BRANCH_A1_UUID);
    });

    // Switch to Cafe B -> branch MUST reset to null and NOT be sent in query
    await user.selectOptions(screen.getByLabelText('Filter by cafe'), CAFE_B_UUID);
    await waitFor(() => {
      const lastUrl = new URL(
        fetchMock.mock.calls[fetchMock.mock.calls.length - 1][0],
        'http://localhost',
      );
      expect(lastUrl.searchParams.get('cafeId')).toBe(CAFE_B_UUID);
      expect(lastUrl.searchParams.has('branchId')).toBe(false);
    });
    expect(setActiveBranchIdMock).toHaveBeenCalledWith(null);

    // Switch back to All Cafes -> cafeId and branchId both omitted
    await user.selectOptions(screen.getByLabelText('Filter by cafe'), '');
    await waitFor(() => {
      const lastUrl = new URL(
        fetchMock.mock.calls[fetchMock.mock.calls.length - 1][0],
        'http://localhost',
      );
      expect(lastUrl.searchParams.has('cafeId')).toBe(false);
      expect(lastUrl.searchParams.has('branchId')).toBe(false);
    });
  });

  it('5. rejects invalid Cafe and Branch UUIDs without falling back to All Cafes', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const { unmount } = renderWithProviders(
      <OwnerAnalyticsDashboard
        initialTimezone="UTC"
        initialCafeId="not-a-valid-uuid"
      />,
    );
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    unmount();

    renderWithProviders(
      <OwnerAnalyticsDashboard
        initialTimezone="UTC"
        initialBranchId="invalid-branch"
      />,
    );
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('6. validates custom date ranges (inverted, invalid calendar date, > 366 inclusive days)', () => {
    expect(
      validateDateRange({ period: 'custom', from: '2026-05-10', to: '2026-05-01' }),
    ).toEqual({ valid: false, errorCode: 'INVERTED_RANGE' });

    expect(
      validateDateRange({ period: 'custom', from: '2026-02-30', to: '2026-03-05' }),
    ).toEqual({ valid: false, errorCode: 'INVALID_FORMAT' });

    // Inclusive 366 days (2025-01-01 to 2026-01-01) -> valid
    expect(
      validateDateRange({ period: 'custom', from: '2025-01-01', to: '2026-01-01' }),
    ).toEqual({ valid: true, errorCode: null });

    // Inclusive 367 days (2025-01-01 to 2026-01-02) -> exceeds 366-day backend limit
    expect(
      validateDateRange({ period: 'custom', from: '2025-01-01', to: '2026-01-02' }),
    ).toEqual({ valid: false, errorCode: 'RANGE_TOO_LARGE' });

    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(
      <OwnerAnalyticsDashboard
        initialPeriod="custom"
        initialFrom="2026-09-10"
        initialTo="2026-09-01"
        initialTimezone="UTC"
      />,
    );
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('7. serializes selected IANA timezone and rejects invalid timezones', async () => {
    const user = userEvent.setup();
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse(makeAnalyticsResponse()));
    vi.stubGlobal('fetch', fetchMock);

    const { unmount } = renderWithProviders(
      <OwnerAnalyticsDashboard initialTimezone="UTC" />,
    );
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    await user.selectOptions(
      screen.getByLabelText('Timezone'),
      'Africa/Cairo',
    );
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const url = new URL(fetchMock.mock.calls[1][0], 'http://localhost');
    expect(url.searchParams.get('timezone')).toBe('Africa/Cairo');
    unmount();

    // Invalid timezone blocks request
    fetchMock.mockClear();
    renderWithProviders(
      <OwnerAnalyticsDashboard initialTimezone="Mars/Olympus_Mons" />,
    );
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('9. protects against stale responses when filters change rapidly', async () => {
    const user = userEvent.setup();
    let resolveFirst!: (res: Response) => void;
    let resolveSecond!: (res: Response) => void;

    const fetchMock = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            resolveSecond = resolve;
          }),
      );
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<OwnerAnalyticsDashboard initialTimezone="UTC" />);

    // Switch to Weekly before Daily finishes
    await user.click(screen.getByRole('button', { name: 'Weekly' }));

    // Resolve newer Weekly request first (completedPurchases = 999)
    await act(async () => {
      resolveSecond(
        jsonResponse(
          makeAnalyticsResponse({
            summary: {
              ...makeAnalyticsResponse().summary,
              completedPurchases: 999,
            },
          }),
        ),
      );
    });

    await waitFor(() => {
      expect(
        within(screen.getByTestId('summary-card-completedPurchases')).getByText(
          '999',
        ),
      ).toBeInTheDocument();
    });

    // Resolve older Daily request late (completedPurchases = 111) -> MUST NOT overwrite
    await act(async () => {
      resolveFirst(
        jsonResponse(
          makeAnalyticsResponse({
            summary: {
              ...makeAnalyticsResponse().summary,
              completedPurchases: 111,
            },
          }),
        ),
      );
    });

    expect(
      within(screen.getByTestId('summary-card-completedPurchases')).getByText(
        '999',
      ),
    ).toBeInTheDocument();
  });

  it('10. renders accessible empty states for all 6 charts when datasets are empty', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(
        makeAnalyticsResponse({
          purchaseTrends: [],
          customerGrowth: [],
          pointsTrends: [],
          rewardRedemptionTrends: [],
          branchPerformance: [],
          loyaltyProgramPerformance: [],
        }),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<OwnerAnalyticsDashboard initialTimezone="UTC" />);

    await waitFor(() => {
      expect(screen.getByTestId('chart-purchase-trends-empty')).toBeInTheDocument();
    });
    expect(screen.getByTestId('chart-customer-growth-empty')).toBeInTheDocument();
    expect(screen.getByTestId('chart-points-trends-empty')).toBeInTheDocument();
    expect(screen.getByTestId('chart-redemption-trends-empty')).toBeInTheDocument();
    expect(screen.getByTestId('chart-branch-performance-empty')).toBeInTheDocument();
    expect(
      screen.getByTestId('chart-loyalty-program-performance-empty'),
    ).toBeInTheDocument();
  });

  it('11. handles missing optional response fields gracefully without fabricating zeros', async () => {
    const partialPayload = {
      scope: { tenantId: TENANT_UUID, cafeId: null, branchId: null },
      summary: {
        completedPurchases: 15,
        // other summary fields intentionally omitted
      },
      // arrays intentionally omitted
    };
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(partialPayload));
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<OwnerAnalyticsDashboard initialTimezone="UTC" />);

    await waitFor(() => {
      expect(screen.getByTestId('owner-analytics-summary')).toBeInTheDocument();
    });

    expect(
      within(screen.getByTestId('summary-card-completedPurchases')).getByText('15'),
    ).toBeInTheDocument();
    // Missing fields show em-dash, NEVER fabricated 0
    expect(
      within(screen.getByTestId('summary-card-newCustomers')).getByText('—'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId('summary-card-pointsEarned')).getByText('—'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('chart-purchase-trends-empty')).toBeInTheDocument();
  });

  it('12. displays API error banner and recovers cleanly on retry', async () => {
    const user = userEvent.setup();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ message: 'Analytics service unavailable' }, 503),
      )
      .mockResolvedValueOnce(jsonResponse(makeAnalyticsResponse()));
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<OwnerAnalyticsDashboard initialTimezone="UTC" />);

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Server error occurred. Please try again later.',
      );
    });

    await user.click(screen.getByRole('button', { name: 'Retry' }));

    await waitFor(() => {
      expect(screen.getByTestId('owner-analytics-summary')).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('13. enforces currency safety by omitting ungrouped monetary totals and explaining why', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse(makeAnalyticsResponse()));
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<OwnerAnalyticsDashboard initialTimezone="UTC" />);

    await waitFor(() => {
      expect(
        screen.getByTestId('analytics-currency-safety-notice'),
      ).toBeInTheDocument();
    });

    // None of the ungrouped monetary figures from summary/trends/branches/programs may appear
    expect(screen.queryByText(/98,765\.43|98765\.43/)).not.toBeInTheDocument();
    expect(screen.queryByText(/432\.10/)).not.toBeInTheDocument();
    expect(screen.queryByText(/54,321\.11|54321\.11/)).not.toBeInTheDocument();
    expect(screen.queryByText(/77,777\.77|77777\.77/)).not.toBeInTheDocument();
  });

  it('14 & 15. supports RTL/LTR, Light/Dark themes, and responsive chart rendering', async () => {
    const user = userEvent.setup();
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse(makeAnalyticsResponse()));
    vi.stubGlobal('fetch', fetchMock);

    function Harness() {
      const { toggleLocale, toggleTheme } = useAppPreferences();
      return (
        <div>
          <button type="button" onClick={toggleLocale}>
            Switch Locale
          </button>
          <button type="button" onClick={toggleTheme}>
            Switch Theme
          </button>
          <OwnerAnalyticsDashboard initialTimezone="UTC" />
        </div>
      );
    }

    renderWithProviders(<Harness />);

    await waitFor(() => {
      expect(screen.getByText('Owner Analytics')).toBeInTheDocument();
    });

    // Responsive containers exist for all 6 charts
    const containers = document.querySelectorAll('.recharts-responsive-container');
    expect(containers.length).toBe(6);

    // Switch to Arabic RTL and Dark theme
    await user.click(screen.getByRole('button', { name: 'Switch Locale' }));
    await user.click(screen.getByRole('button', { name: 'Switch Theme' }));

    expect(document.documentElement.dir).toBe('rtl');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(screen.getByText('تحليلات الأعمال')).toBeInTheDocument();
    expect(screen.getByText('اتجاهات المشتريات')).toBeInTheDocument();
  });
});
