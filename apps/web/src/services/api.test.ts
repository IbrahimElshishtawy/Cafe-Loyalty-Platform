import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  apiRequest,
  clearStoredSession,
  onSessionExpired,
  platformApiRequest,
  resetSessionExpiredFlag,
  setStoredTenantId,
} from './api';

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

describe('apiRequest & Authentication Transport Hardening', () => {
  beforeEach(() => {
    clearStoredSession();
    resetSessionExpiredFlag();
    document.cookie = 'cl_csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('includes credentials: include and injects X-CSRF-Token on mutating requests only', async () => {
    document.cookie = 'cl_csrf=csrf-secret-123; path=/';
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ ok: true }))
      .mockResolvedValueOnce(jsonResponse({ created: true }));
    vi.stubGlobal('fetch', fetchMock);

    await apiRequest('/cafes');
    await apiRequest('/purchases', { method: 'POST', body: { amount: '50.00' } });

    expect(fetchMock).toHaveBeenCalledTimes(2);

    const [, getInit] = fetchMock.mock.calls[0];
    expect(getInit.credentials).toBe('include');
    expect((getInit.headers as Record<string, string>)['X-CSRF-Token']).toBeUndefined();

    const [, postInit] = fetchMock.mock.calls[1];
    expect(postInit.credentials).toBe('include');
    expect((postInit.headers as Record<string, string>)['X-CSRF-Token']).toBe(
      'csrf-secret-123',
    );
  });

  it('retries original request after successful 401 -> /auth/refresh rotation', async () => {
    document.cookie = 'cl_csrf=csrf-initial; path=/';
    const fetchMock = vi
      .fn()
      // 1. Initial call returns 401
      .mockResolvedValueOnce(jsonResponse({ message: 'Unauthorized' }, 401))
      // 2. Refresh call succeeds and returns rotated CSRF header
      .mockResolvedValueOnce(
        jsonResponse({ ok: true }, 200, { 'X-CSRF-Token': 'csrf-rotated' }),
      )
      // 3. Retried original call succeeds
      .mockResolvedValueOnce(jsonResponse({ id: 'cafe-1' }, 200));
    vi.stubGlobal('fetch', fetchMock);

    const onExpired = vi.fn();
    const unsub = onSessionExpired(onExpired);

    const result = await apiRequest<{ id: string }>('/cafes/cafe-1');
    unsub();

    expect(result).toEqual({ id: 'cafe-1' });
    expect(onExpired).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[1][0]).toContain('/auth/refresh');
    expect(fetchMock.mock.calls[1][1].credentials).toBe('include');
    expect(localStorage.getItem('cl_access_token')).toBeNull();
    expect(localStorage.getItem('cl_refresh_token')).toBeNull();
  });

  it('notifies session-expired listeners ONCE across concurrent permanent refresh failures', async () => {
    setStoredTenantId('tenant-stale');
    localStorage.setItem('cl_active_cafe_id', 'cafe-stale');

    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/auth/refresh')) {
        return Promise.resolve(jsonResponse({ message: 'Refresh expired' }, 401));
      }
      return Promise.resolve(jsonResponse({ message: 'Unauthorized' }, 401));
    });
    vi.stubGlobal('fetch', fetchMock);

    const expiredListener = vi.fn();
    const unsub = onSessionExpired(expiredListener);

    const results = await Promise.allSettled([
      apiRequest('/dashboard/overview'),
      apiRequest('/dashboard/analytics'),
      apiRequest('/dashboard/branches'),
    ]);
    unsub();

    expect(results.every((r) => r.status === 'rejected')).toBe(true);
    expect(expiredListener).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('cl_active_tenant_id')).toBeNull();
    expect(localStorage.getItem('cl_active_cafe_id')).toBeNull();
  });

  it('does not trigger session-expired notification when suppressSessionExpired or skipAuth is true', async () => {
    const fetchMock = vi
      .fn()
      .mockImplementation(() =>
        Promise.resolve(jsonResponse({ message: 'Unauthorized' }, 401)),
      );
    vi.stubGlobal('fetch', fetchMock);

    const expiredListener = vi.fn();
    const unsub = onSessionExpired(expiredListener);

    await expect(
      apiRequest('/auth/me', { suppressSessionExpired: true }),
    ).rejects.toBeInstanceOf(ApiError);
    await expect(
      apiRequest('/customer-auth/session', { skipAuth: true }),
    ).rejects.toBeInstanceOf(ApiError);
    unsub();

    expect(expiredListener).not.toHaveBeenCalled();
  });

  it('handles concurrent refresh HTTP 409 safely via Web Locks and retries original request', async () => {
    const lockRequest = vi.fn(
      async (_name: string, cb: () => Promise<unknown>) => cb(),
    );
    Object.defineProperty(navigator, 'locks', {
      value: { request: lockRequest },
      configurable: true,
    });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ message: 'Unauthorized' }, 401))
      .mockResolvedValueOnce(jsonResponse({ message: 'Token already rotated' }, 409))
      .mockResolvedValueOnce(jsonResponse({ ok: true }, 200));
    vi.stubGlobal('fetch', fetchMock);

    const expiredListener = vi.fn();
    const unsub = onSessionExpired(expiredListener);

    const data = await apiRequest<{ ok: boolean }>('/manager/dashboard');
    unsub();

    expect(data).toEqual({ ok: true });
    expect(lockRequest).toHaveBeenCalledWith(
      'cl_auth_refresh_lock',
      expect.any(Function),
    );
    expect(expiredListener).not.toHaveBeenCalled();
  });

  it('never sends X-Tenant-Id on Platform Admin requests even when a tenant is in localStorage', async () => {
    setStoredTenantId('stale-tenant-uuid');
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ data: [] }));
    vi.stubGlobal('fetch', fetchMock);

    await platformApiRequest('/platform-admin/tenants');

    const [, init] = fetchMock.mock.calls[0];
    expect((init.headers as Record<string, string>)['X-Tenant-Id']).toBeUndefined();
  });

  it('AUD-6.1-M1: clears session and notifies expiry once when a retried request still returns 401', async () => {
    setStoredTenantId('tenant-active');
    localStorage.setItem('cl_active_cafe_id', 'cafe-active');

    const fetchMock = vi
      .fn()
      // 1. Initial request returns 401
      .mockResolvedValueOnce(jsonResponse({ message: 'Unauthorized' }, 401))
      // 2. Refresh returns 409 (another tab rotated or logged out)
      .mockResolvedValueOnce(jsonResponse({ message: 'Conflict' }, 409))
      // 3. Retried request STILL returns 401 (session revoked)
      .mockResolvedValueOnce(jsonResponse({ message: 'Unauthorized' }, 401));
    vi.stubGlobal('fetch', fetchMock);

    const expiredListener = vi.fn();
    const unsub = onSessionExpired(expiredListener);

    await expect(apiRequest('/dashboard/overview')).rejects.toBeInstanceOf(ApiError);
    unsub();

    expect(expiredListener).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('cl_active_tenant_id')).toBeNull();
    expect(localStorage.getItem('cl_active_cafe_id')).toBeNull();
  });

  it('AUD-6.1-L4: preserves stored session and does not notify expiry on transient network error during refresh', async () => {
    setStoredTenantId('tenant-keep');
    localStorage.setItem('cl_active_cafe_id', 'cafe-keep');

    const fetchMock = vi
      .fn()
      // 1. Initial request returns 401
      .mockResolvedValueOnce(jsonResponse({ message: 'Unauthorized' }, 401))
      // 2. Refresh fails with a transient network error
      .mockRejectedValueOnce(new TypeError('Failed to fetch'));
    vi.stubGlobal('fetch', fetchMock);

    const expiredListener = vi.fn();
    const unsub = onSessionExpired(expiredListener);

    await expect(apiRequest('/dashboard/overview')).rejects.toBeInstanceOf(ApiError);
    unsub();

    expect(expiredListener).not.toHaveBeenCalled();
    expect(localStorage.getItem('cl_active_tenant_id')).toBe('tenant-keep');
    expect(localStorage.getItem('cl_active_cafe_id')).toBe('cafe-keep');
  });
});
