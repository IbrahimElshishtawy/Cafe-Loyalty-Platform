'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  apiRequest,
  type ApiRequestOptions,
  formatApiError,
  isAbortError,
} from '@/services/api';
import { useAppPreferences } from '@/providers/app-provider';

export interface UseApiQueryOptions {
  /** Set false to prevent fetching until prerequisites (e.g., tenantId, role, valid filter) are ready. */
  enabled?: boolean;
  /** Explicit tenantId override; pass `null` for Platform Admin endpoints. */
  tenantId?: string | null;
  skipAuth?: boolean;
}

export interface UseApiQueryResult<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
  setData: React.Dispatch<React.SetStateAction<T | null>>;
}

/**
 * Lightweight data-fetching hook compatible with `apiRequest` & `AuthProvider`:
 * - Aborts in-flight requests on unmount or path/tenant/filter change
 * - Uses monotonic sequence numbers so stale responses never overwrite newer results
 */
export function useApiQuery<T>(
  path: string | null,
  options: UseApiQueryOptions = {},
): UseApiQueryResult<T> {
  const { enabled = true, tenantId, skipAuth } = options;
  const { t } = useAppPreferences();
  const tRef = useRef(t);
  tRef.current = t;

  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState<boolean>(Boolean(enabled && path));
  const [error, setError] = useState<string | null>(null);

  const seqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const scopeKey = `${tenantId ?? ''}|${path ?? ''}`;
  const prevScopeKeyRef = useRef(scopeKey);

  const execute = useCallback(async () => {
    const scopeChanged = prevScopeKeyRef.current !== scopeKey;
    prevScopeKeyRef.current = scopeKey;

    if (!enabled || !path) {
      abortRef.current?.abort();
      seqRef.current += 1;
      setData(null);
      setError(null);
      setLoading(false);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++seqRef.current;

    if (scopeChanged) {
      setData(null);
    }
    setLoading(true);
    setError(null);

    const requestOptions: ApiRequestOptions = {
      signal: controller.signal,
      skipAuth,
    };
    if (tenantId !== undefined) {
      requestOptions.tenantId = tenantId;
    }

    try {
      const result = await apiRequest<T>(path, requestOptions);
      if (seq !== seqRef.current) return;
      setData(result);
      setError(null);
    } catch (err) {
      if (isAbortError(err) || seq !== seqRef.current) return;
      setError(formatApiError(err, tRef.current));
    } finally {
      if (seq === seqRef.current) {
        setLoading(false);
      }
    }
  }, [enabled, path, tenantId, skipAuth, scopeKey]);

  useEffect(() => {
    execute();
    return () => {
      abortRef.current?.abort();
    };
  }, [execute]);

  return {
    data,
    loading,
    error,
    refetch: execute,
    setData,
  };
}
