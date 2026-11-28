const API_BASE =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000/api/v1';

export class ApiError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

const STORAGE_ACCESS = 'cl_access_token';
const STORAGE_REFRESH = 'cl_refresh_token';
const STORAGE_TENANT = 'cl_active_tenant_id';

export function getStoredTokens() {
  if (typeof window === 'undefined') {
    return { accessToken: null, refreshToken: null, tenantId: null };
  }
  return {
    accessToken: localStorage.getItem(STORAGE_ACCESS),
    refreshToken: localStorage.getItem(STORAGE_REFRESH),
    tenantId: localStorage.getItem(STORAGE_TENANT),
  };
}

export function setStoredTokens(
  accessToken: string,
  refreshToken: string,
) {
  if (typeof window === 'undefined') return;
  localStorage.setItem(STORAGE_ACCESS, accessToken);
  localStorage.setItem(STORAGE_REFRESH, refreshToken);
}

export function setStoredTenantId(tenantId: string | null) {
  if (typeof window === 'undefined') return;
  if (tenantId) {
    localStorage.setItem(STORAGE_TENANT, tenantId);
  } else {
    localStorage.removeItem(STORAGE_TENANT);
  }
}

export function clearStoredSession() {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(STORAGE_ACCESS);
  localStorage.removeItem(STORAGE_REFRESH);
  localStorage.removeItem(STORAGE_TENANT);
}

async function tryRefreshToken(): Promise<string | null> {
  const { refreshToken } = getStoredTokens();
  if (!refreshToken) return null;

  try {
    const res = await fetch(`${API_BASE}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });
    if (!res.ok) {
      clearStoredSession();
      return null;
    }
    const data = await res.json();
    if (data.accessToken && data.refreshToken) {
      setStoredTokens(data.accessToken, data.refreshToken);
      return data.accessToken as string;
    }
    return null;
  } catch {
    return null;
  }
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  tenantId?: string | null;
  skipAuth?: boolean;
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
  _retried = false,
): Promise<T> {
  const { accessToken, tenantId: storedTenantId } = getStoredTokens();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (!options.skipAuth && accessToken) {
    headers['Authorization'] = `Bearer ${accessToken}`;
  }

  const effectiveTenant =
    options.tenantId !== undefined ? options.tenantId : storedTenantId;
  if (effectiveTenant) {
    headers['X-Tenant-Id'] = effectiveTenant;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  if (res.status === 401 && !options.skipAuth && !_retried) {
    const newToken = await tryRefreshToken();
    if (newToken) {
      return apiRequest<T>(path, options, true);
    }
  }

  const text = await res.text();
  const parsed = text ? JSON.parse(text) : null;

  if (!res.ok) {
    const msg = Array.isArray(parsed?.message)
      ? parsed.message.join(', ')
      : parsed?.message || `Request failed (${res.status})`;
    throw new ApiError(res.status, msg, parsed);
  }

  return parsed as T;
}
