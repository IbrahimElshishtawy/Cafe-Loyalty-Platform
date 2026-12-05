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

const STORAGE_TENANT = 'cl_active_tenant_id';
const STORAGE_CAFE = 'cl_active_cafe_id';
const STORAGE_BRANCH = 'cl_active_branch_id';

let inMemoryCsrfToken: string | null = null;

export type SessionExpiredListener = () => void;
const sessionExpiredListeners = new Set<SessionExpiredListener>();
let sessionExpiredNotified = false;

export function onSessionExpired(listener: SessionExpiredListener): () => void {
  sessionExpiredListeners.add(listener);
  return () => {
    sessionExpiredListeners.delete(listener);
  };
}

export function resetSessionExpiredFlag() {
  sessionExpiredNotified = false;
}

function notifySessionExpired() {
  if (sessionExpiredNotified) return;
  sessionExpiredNotified = true;
  for (const listener of sessionExpiredListeners) {
    try {
      listener();
    } catch {
      // Isolate listener failures so all subscribers run safely.
    }
  }
}

/**
 * AUD-021: Always prefer the live browser `cl_csrf` cookie over stale tab-local memory
 * so CSRF rotations performed in another tab immediately propagate to all open tabs.
 */
function getCsrfToken(): string | null {
  if (typeof document !== 'undefined') {
    const match = document.cookie
      .split(';')
      .map((c) => c.trim())
      .find((c) => c.startsWith('cl_csrf='));
    if (match) {
      const cookieVal = decodeURIComponent(match.slice('cl_csrf='.length));
      if (cookieVal) {
        inMemoryCsrfToken = cookieVal;
        return cookieVal;
      }
    }
  }
  return inMemoryCsrfToken;
}

export function getStoredTokens() {
  if (typeof window === 'undefined') {
    return { tenantId: null };
  }
  return {
    tenantId: localStorage.getItem(STORAGE_TENANT),
  };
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
  inMemoryCsrfToken = null;
  if (typeof window === 'undefined') return;
  // Also purge any legacy localStorage JWT keys from prior builds
  localStorage.removeItem('cl_access_token');
  localStorage.removeItem('cl_refresh_token');
  localStorage.removeItem(STORAGE_TENANT);
  localStorage.removeItem(STORAGE_CAFE);
  localStorage.removeItem(STORAGE_BRANCH);
}

export function isAbortError(err: unknown): boolean {
  return (
    err instanceof DOMException && err.name === 'AbortError'
  ) || (err instanceof Error && err.name === 'AbortError');
}

export function formatApiError(
  err: unknown,
  t: (ar: string, en: string) => string,
): string {
  if (err instanceof ApiError) {
    if (err.statusCode === 0) {
      return t(
        'تعذر الاتصال بالخادم. تحقق من اتصالك بالإنترنت وحاول مجدداً.',
        'Network error: unable to reach the server. Please try again.',
      );
    }
    if (err.statusCode === 401) {
      return err.message || t(
        'انتهت جلستك. يرجى تسجيل الدخول مرة أخرى.',
        'Your session has expired. Please sign in again.',
      );
    }
    if (err.statusCode === 403) {
      return err.message || t(
        'ليست لديك صلاحية للوصول إلى هذا المورد.',
        'You do not have permission to access this resource.',
      );
    }
    if (err.statusCode === 404) {
      return err.message || t(
        'المورد المطلوب غير موجود.',
        'The requested resource was not found.',
      );
    }
    if (err.statusCode === 409) {
      return err.message || t(
        'تعارض في البيانات. قد يكون السجل موجوداً بالفعل.',
        'Conflict: this record already exists or was modified.',
      );
    }
    if (err.statusCode >= 500) {
      return t(
        'حدث خطأ غير متوقع في الخادم. يرجى المحاولة لاحقاً.',
        'Server error occurred. Please try again later.',
      );
    }
    return err.message;
  }
  if (err instanceof Error) return err.message;
  return t('حدث خطأ غير متوقع', 'An unexpected error occurred');
}

type RefreshOutcome = 'refreshed' | 'expired' | 'network_error';

let refreshInFlight: Promise<RefreshOutcome> | null = null;

async function executeRefreshCall(): Promise<RefreshOutcome> {
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    const csrf = getCsrfToken();
    if (csrf) headers['X-CSRF-Token'] = csrf;

    const res = await fetch(`${API_BASE}/auth/refresh`, {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify({}),
    });

    // Another tab rotated the refresh token concurrently; cookies are already updated.
    if (res.status === 409) {
      inMemoryCsrfToken = null;
      resetSessionExpiredFlag();
      return 'refreshed';
    }

    if (!res.ok) {
      clearStoredSession();
      return 'expired';
    }
    const nextCsrf = res.headers.get('X-CSRF-Token');
    if (nextCsrf) inMemoryCsrfToken = nextCsrf;
    resetSessionExpiredFlag();
    return 'refreshed';
  } catch {
    return 'network_error';
  }
}

/**
 * AUD-022: Coordinates refresh across same-origin browser tabs via the Web Locks API
 * (without storing any tokens in localStorage/sessionStorage) and deduplicates in-tab calls.
 */
async function tryRefreshToken(): Promise<RefreshOutcome> {
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    try {
      const nav =
        typeof navigator !== 'undefined'
          ? (navigator as Navigator & {
              locks?: {
                request: <R>(
                  name: string,
                  cb: () => Promise<R>,
                ) => Promise<R>;
              };
            })
          : undefined;

      if (nav?.locks?.request) {
        return await nav.locks.request('cl_auth_refresh_lock', () =>
          executeRefreshCall(),
        );
      }

      return await executeRefreshCall();
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  tenantId?: string | null;
  skipAuth?: boolean;
  /** Suppresses global session-expired redirect (used for initial session restore probes). */
  suppressSessionExpired?: boolean;
  signal?: AbortSignal;
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
  _retried = false,
): Promise<T> {
  const { tenantId: storedTenantId } = getStoredTokens();
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (method !== 'GET') {
    const csrf = getCsrfToken();
    if (csrf) {
      headers['X-CSRF-Token'] = csrf;
    }
  }

  const effectiveTenant =
    options.tenantId !== undefined ? options.tenantId : storedTenantId;
  if (effectiveTenant) {
    headers['X-Tenant-Id'] = effectiveTenant;
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      credentials: 'include',
      signal: options.signal,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch (err) {
    if (isAbortError(err)) throw err;
    throw new ApiError(0, 'Network error: unable to reach server');
  }

  const nextCsrf = res.headers.get('X-CSRF-Token');
  if (nextCsrf) {
    inMemoryCsrfToken = nextCsrf;
  }

  if (res.status === 401 && !options.skipAuth) {
    if (!_retried) {
      const outcome = await tryRefreshToken();
      if (outcome === 'refreshed') {
        return apiRequest<T>(path, options, true);
      }
      if (outcome === 'expired' && !options.suppressSessionExpired) {
        notifySessionExpired();
      }
    } else {
      // Retried request still received 401 (e.g., concurrent tab logged out or revoked family)
      clearStoredSession();
      if (!options.suppressSessionExpired) {
        notifySessionExpired();
      }
    }
  }

  const text = await res.text();
  let parsed: any = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { message: text };
    }
  }

  if (!res.ok) {
    const msg = Array.isArray(parsed?.message)
      ? parsed.message.join(', ')
      : parsed?.message || `Request failed (${res.status})`;
    throw new ApiError(res.status, msg, parsed);
  }

  return parsed as T;
}

/**
 * Helper for Platform Admin API requests that guarantees `X-Tenant-Id` is never attached.
 */
export function platformApiRequest<T>(
  path: string,
  options: Omit<ApiRequestOptions, 'tenantId'> = {},
): Promise<T> {
  return apiRequest<T>(path, { ...options, tenantId: null });
}
