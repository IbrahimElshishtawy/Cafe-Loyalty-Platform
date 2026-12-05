import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  assertValidUuid,
  buildQueryString,
  isValidUuid,
  normalizeUuidParam,
} from '@/lib/query-params';
import {
  clearStoredSession,
  resetSessionExpiredFlag,
  setStoredTenantId,
} from '@/services/api';
import {
  buildCafeBranchesListPath,
  buildCafeRedemptionsPath,
  buildCafesListPath,
  buildOwnerActivityPath,
  buildOwnerAnalyticsPath,
  buildOwnerBranchDetailPath,
  buildOwnerBranchesPath,
  buildOwnerOverviewPath,
  createBranch,
  createCafe,
  getCafe,
  getOwnerActivity,
  getOwnerAnalytics,
  getOwnerBranchDetail,
  getOwnerBranches,
  getOwnerOverview,
  listCafeBranches,
  listCafeRedemptions,
  listCafes,
  updateBranch,
  updateCafe,
} from './dashboard-api';

const TENANT_UUID = '11111111-1111-4111-8111-111111111111';
const CAFE_UUID = '22222222-2222-4222-8222-222222222222';
const BRANCH_UUID = '33333333-3333-4333-8333-333333333333';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Safe Query Parameter Serialization', () => {
  it('validates and normalizes UUIDs strictly', () => {
    expect(isValidUuid(CAFE_UUID)).toBe(true);
    expect(isValidUuid(`  ${CAFE_UUID}  `)).toBe(true);
    expect(isValidUuid('')).toBe(false);
    expect(isValidUuid('   ')).toBe(false);
    expect(isValidUuid('all')).toBe(false);
    expect(isValidUuid('not-a-uuid')).toBe(false);
    expect(isValidUuid(null)).toBe(false);
    expect(isValidUuid(undefined)).toBe(false);

    expect(normalizeUuidParam(` ${CAFE_UUID} `)).toBe(CAFE_UUID);
    expect(normalizeUuidParam('')).toBeUndefined();
    expect(normalizeUuidParam('all')).toBeUndefined();

    expect(assertValidUuid(BRANCH_UUID, 'branchId')).toBe(BRANCH_UUID);
    expect(() => assertValidUuid('', 'branchId')).toThrow(/Invalid branchId/);
    expect(() => assertValidUuid('not-a-uuid', 'cafeId')).toThrow(
      /Invalid cafeId/,
    );
  });

  it('omits nullish UUIDs, empty general strings, and non-positive pagination numbers', () => {
    expect(
      buildQueryString({
        cafeId: undefined,
        branchId: null,
        period: '   ',
        from: null,
        to: undefined,
        timezone: '',
        page: 0,
        limit: -5,
        recentLimit: Number.NaN,
      }),
    ).toBe('');
  });

  it('rejects explicitly supplied invalid UUID query parameters instead of silently dropping them', () => {
    expect(() => buildQueryString({ cafeId: '' })).toThrow(/Invalid cafeId/);
    expect(() => buildQueryString({ cafeId: 'all' })).toThrow(/Invalid cafeId/);
    expect(() => buildQueryString({ cafeId: 'not-a-uuid' })).toThrow(
      /Invalid cafeId/,
    );
    expect(() => buildQueryString({ branchId: 'bad-branch' })).toThrow(
      /Invalid branchId/,
    );
  });

  it('serializes valid UUIDs, trimmed strings, and positive integers cleanly', () => {
    expect(
      buildQueryString({
        cafeId: ` ${CAFE_UUID} `,
        branchId: BRANCH_UUID,
        period: 'weekly',
        from: '2026-11-01',
        to: '2026-11-30',
        timezone: ' Africa/Cairo ',
        page: 2,
        limit: 25,
      }),
    ).toBe(
      `?cafeId=${CAFE_UUID}&branchId=${BRANCH_UUID}&period=weekly&from=2026-11-01&to=2026-11-30&timezone=Africa%2FCairo&page=2&limit=25`,
    );
  });
});

describe('Owner Dashboard Path Builders', () => {
  it('omits cafeId only for intentionally omitted All Cafes (undefined or null) and rejects invalid UUIDs', () => {
    expect(buildOwnerOverviewPath()).toBe('/dashboard/overview');
    expect(buildOwnerOverviewPath({ cafeId: undefined })).toBe('/dashboard/overview');
    expect(buildOwnerOverviewPath({ cafeId: null })).toBe('/dashboard/overview');
    expect(buildOwnerOverviewPath({ cafeId: CAFE_UUID })).toBe(
      `/dashboard/overview?cafeId=${CAFE_UUID}`,
    );

    expect(() => buildOwnerOverviewPath({ cafeId: '' })).toThrow(/Invalid cafeId/);
    expect(() => buildOwnerOverviewPath({ cafeId: 'all' })).toThrow(/Invalid cafeId/);
    expect(() => buildOwnerOverviewPath({ cafeId: 'not-a-uuid' })).toThrow(
      /Invalid cafeId/,
    );
  });

  it('builds analytics, branches, branch detail, activity, and operational paths safely', () => {
    expect(
      buildOwnerAnalyticsPath({
        cafeId: CAFE_UUID,
        branchId: null,
        period: 'custom',
        from: '2026-11-01',
        to: '2026-11-15',
        timezone: 'Africa/Cairo',
      }),
    ).toBe(
      `/dashboard/analytics?cafeId=${CAFE_UUID}&period=custom&from=2026-11-01&to=2026-11-15&timezone=Africa%2FCairo`,
    );

    expect(
      buildOwnerBranchesPath({
        cafeId: null,
        page: 1,
        limit: 10,
        period: 'monthly',
      }),
    ).toBe('/dashboard/branches?page=1&limit=10&period=monthly');

    expect(
      buildOwnerBranchDetailPath(BRANCH_UUID, {
        period: 'daily',
        recentLimit: 15,
      }),
    ).toBe(`/dashboard/branches/${BRANCH_UUID}?period=daily&recentLimit=15`);

    expect(
      buildOwnerActivityPath({
        action: ' CAFE_UPDATED ',
        from: '2026-11-01',
        to: '2026-11-30',
        timezone: 'UTC',
        page: 2,
        limit: 20,
      }),
    ).toBe(
      '/dashboard/activity?action=CAFE_UPDATED&from=2026-11-01&to=2026-11-30&timezone=UTC&page=2&limit=20',
    );

    expect(buildCafesListPath({ page: 1, limit: 50 })).toBe(
      '/cafes?page=1&limit=50',
    );
    expect(buildCafeBranchesListPath(CAFE_UUID, { page: 1, limit: 20 })).toBe(
      `/cafes/${CAFE_UUID}/branches?page=1&limit=20`,
    );
    expect(buildCafeRedemptionsPath(CAFE_UUID, { page: 2, limit: 10 })).toBe(
      `/rewards/redemptions/cafe/${CAFE_UUID}?page=2&limit=10`,
    );
  });

  it('rejects invalid path UUIDs before sending any network request', () => {
    expect(() => buildOwnerBranchDetailPath('invalid-id')).toThrow(
      /Invalid branchId/,
    );
    expect(() => buildCafeBranchesListPath('')).toThrow(/Invalid cafeId/);
    expect(() => buildCafeRedemptionsPath('../etc')).toThrow(/Invalid cafeId/);
  });
});

describe('Typed Owner Dashboard API Service', () => {
  beforeEach(() => {
    clearStoredSession();
    resetSessionExpiredFlag();
    setStoredTenantId(TENANT_UUID);
    document.cookie = 'cl_csrf=csrf-token-621; path=/';
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('calls GET /dashboard/overview without cafeId for All Cafes and forwards AbortSignal', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        scope: { tenantId: TENANT_UUID, cafeId: null },
        metrics: { totalCafes: 2 },
        recentActivity: [],
        recentPurchases: [],
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const controller = new AbortController();
    const res = await getOwnerOverview(
      { cafeId: null },
      { signal: controller.signal },
    );

    expect(res.scope.cafeId).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toMatch(/\/dashboard\/overview$/);
    expect(init.method).toBe('GET');
    expect(init.credentials).toBe('include');
    expect(init.signal).toBe(controller.signal);
    expect((init.headers as Record<string, string>)['X-Tenant-Id']).toBe(
      TENANT_UUID,
    );
    expect(
      (init.headers as Record<string, string>)['X-CSRF-Token'],
    ).toBeUndefined();
  });

  it('calls GET /dashboard/analytics, /dashboard/branches, /dashboard/branches/:id, and /dashboard/activity', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ summary: { completedPurchases: 5 } }))
      .mockResolvedValueOnce(jsonResponse({ data: [], meta: { total: 0, page: 1, limit: 20, totalPages: 0 } }))
      .mockResolvedValueOnce(jsonResponse({ branch: { id: BRANCH_UUID } }))
      .mockResolvedValueOnce(jsonResponse({ data: [], meta: { total: 0, page: 1, limit: 20, totalPages: 0 } }));
    vi.stubGlobal('fetch', fetchMock);

    await getOwnerAnalytics({
      cafeId: CAFE_UUID,
      branchId: BRANCH_UUID,
      period: 'weekly',
      timezone: 'Africa/Cairo',
    });
    await getOwnerBranches({ cafeId: CAFE_UUID, page: 1, limit: 10 });
    await getOwnerBranchDetail(BRANCH_UUID, { period: 'monthly', recentLimit: 5 });
    await getOwnerActivity({ action: 'BRANCH_UPDATED', page: 1, limit: 25 });

    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(fetchMock.mock.calls[0][0]).toContain(
      `/dashboard/analytics?cafeId=${CAFE_UUID}&branchId=${BRANCH_UUID}&period=weekly&timezone=Africa%2FCairo`,
    );
    expect(fetchMock.mock.calls[1][0]).toContain(
      `/dashboard/branches?cafeId=${CAFE_UUID}&page=1&limit=10`,
    );
    expect(fetchMock.mock.calls[2][0]).toContain(
      `/dashboard/branches/${BRANCH_UUID}?period=monthly&recentLimit=5`,
    );
    expect(fetchMock.mock.calls[3][0]).toContain(
      '/dashboard/activity?action=BRANCH_UPDATED&page=1&limit=25',
    );
  });

  it('calls operational Cafe & Branch CRUD endpoints with CSRF headers on mutations', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ data: [], meta: { total: 0, page: 1, limit: 50, totalPages: 0 } }))
      .mockResolvedValueOnce(jsonResponse({ id: CAFE_UUID, name: 'Roast' }))
      .mockResolvedValueOnce(jsonResponse({ id: CAFE_UUID, name: 'Roast New' }))
      .mockResolvedValueOnce(jsonResponse({ id: CAFE_UUID, status: 'INACTIVE' }))
      .mockResolvedValueOnce(jsonResponse({ data: [], meta: { total: 0, page: 1, limit: 50, totalPages: 0 } }))
      .mockResolvedValueOnce(jsonResponse({ id: BRANCH_UUID, name: 'Maadi' }))
      .mockResolvedValueOnce(jsonResponse({ id: BRANCH_UUID, geofenceRadius: 250 }))
      .mockResolvedValueOnce(jsonResponse({ data: [], meta: { total: 0, page: 1, limit: 20, totalPages: 0 } }));
    vi.stubGlobal('fetch', fetchMock);

    await listCafes({ page: 1, limit: 50 });
    await getCafe(CAFE_UUID);
    await createCafe({ name: 'Roast New', currency: 'EGP' });
    await updateCafe(CAFE_UUID, { status: 'INACTIVE' });
    await listCafeBranches(CAFE_UUID, { page: 1, limit: 50 });
    await createBranch(CAFE_UUID, {
      name: 'Maadi',
      latitude: 29.9602,
      longitude: 31.2569,
      geofenceRadius: 200,
    });
    await updateBranch(BRANCH_UUID, {
      geofenceRadius: 250,
      checkinRadiusMeters: 60,
    });
    await listCafeRedemptions(CAFE_UUID, { page: 1, limit: 20 });

    expect(fetchMock).toHaveBeenCalledTimes(8);

    // POST /cafes
    expect(fetchMock.mock.calls[2][0]).toMatch(/\/cafes$/);
    expect(fetchMock.mock.calls[2][1].method).toBe('POST');
    expect(
      (fetchMock.mock.calls[2][1].headers as Record<string, string>)['X-CSRF-Token'],
    ).toBe('csrf-token-621');

    // PATCH /cafes/:cafeId
    expect(fetchMock.mock.calls[3][0]).toContain(`/cafes/${CAFE_UUID}`);
    expect(fetchMock.mock.calls[3][1].method).toBe('PATCH');
    expect(
      (fetchMock.mock.calls[3][1].headers as Record<string, string>)['X-CSRF-Token'],
    ).toBe('csrf-token-621');

    // POST /cafes/:cafeId/branches
    expect(fetchMock.mock.calls[5][0]).toContain(`/cafes/${CAFE_UUID}/branches`);
    expect(fetchMock.mock.calls[5][1].method).toBe('POST');

    // PATCH /branches/:branchId
    expect(fetchMock.mock.calls[6][0]).toContain(`/branches/${BRANCH_UUID}`);
    expect(fetchMock.mock.calls[6][1].method).toBe('PATCH');

    // GET /rewards/redemptions/cafe/:cafeId
    expect(fetchMock.mock.calls[7][0]).toContain(
      `/rewards/redemptions/cafe/${CAFE_UUID}?page=1&limit=20`,
    );
    expect(fetchMock.mock.calls[7][1].method).toBe('GET');
  });

  it('never calls fetch when a path UUID is invalid', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    expect(() => getOwnerBranchDetail('bad-uuid')).toThrow(/Invalid branchId/);
    expect(() => updateCafe('bad-uuid', { name: 'X' })).toThrow(/Invalid cafeId/);
    expect(() => createBranch('', { name: 'X' })).toThrow(/Invalid cafeId/);
    expect(() => updateBranch('   ', { name: 'X' })).toThrow(/Invalid branchId/);
    expect(() => listCafeRedemptions('all')).toThrow(/Invalid cafeId/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
