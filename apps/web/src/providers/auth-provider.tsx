'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  apiRequest,
  clearStoredSession,
  getStoredTokens,
  setStoredTenantId,
} from '@/services/api';
import {
  AuthResponse,
  CafeItem,
  PaginatedResponse,
  TenantMembershipSummary,
  UserProfile,
} from '@/types/api';

interface AuthContextValue {
  user: UserProfile | null;
  loading: boolean;
  activeTenantId: string | null;
  activeTenant: TenantMembershipSummary | null;
  cafes: CafeItem[];
  activeCafe: CafeItem | null;
  setActiveTenantId: (tenantId: string) => void;
  setActiveCafeId: (cafeId: string) => void;
  refreshSession: () => Promise<void>;
  login: (identifier: string, password: string) => Promise<void>;
  register: (payload: {
    fullName: string;
    email?: string;
    phone?: string;
    password: string;
  }) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTenantId, setActiveTenantIdState] = useState<string | null>(null);
  const [cafes, setCafes] = useState<CafeItem[]>([]);
  const [activeCafeId, setActiveCafeIdState] = useState<string | null>(null);
  const cafeLoadSeqRef = useRef(0);

  const loadCafesForTenant = useCallback(async (tenantId: string) => {
    const seq = ++cafeLoadSeqRef.current;
    try {
      const res = await apiRequest<PaginatedResponse<CafeItem>>(
        '/cafes?limit=50',
        { tenantId },
      );
      if (seq !== cafeLoadSeqRef.current) return;
      setCafes(res.data);
      const savedCafe = localStorage.getItem('cl_active_cafe_id');
      const matched = res.data.find((c) => c.id === savedCafe) ?? res.data[0];
      if (matched) {
        setActiveCafeIdState(matched.id);
        localStorage.setItem('cl_active_cafe_id', matched.id);
      } else {
        setActiveCafeIdState(null);
      }
    } catch {
      if (seq !== cafeLoadSeqRef.current) return;
      setCafes([]);
      setActiveCafeIdState(null);
    }
  }, []);

  const refreshSession = useCallback(async () => {
    const { tenantId: storedTenant } = getStoredTokens();

    try {
      const profile = await apiRequest<UserProfile>('/auth/me');
      setUser(profile);

      const memberships = profile.tenantMemberships ?? [];
      const chosenTenant =
        memberships.find((m) => m.tenantId === storedTenant)?.tenantId ??
        memberships[0]?.tenantId ??
        null;

      setActiveTenantIdState(chosenTenant);
      setStoredTenantId(chosenTenant);

      if (chosenTenant) {
        await loadCafesForTenant(chosenTenant);
      } else {
        setCafes([]);
        setActiveCafeIdState(null);
      }
    } catch {
      clearStoredSession();
      setUser(null);
      setActiveTenantIdState(null);
      setCafes([]);
      setActiveCafeIdState(null);
    } finally {
      setLoading(false);
    }
  }, [loadCafesForTenant]);

  useEffect(() => {
    refreshSession();
  }, [refreshSession]);

  const setActiveTenantId = useCallback(
    (tenantId: string) => {
      setActiveTenantIdState(tenantId);
      setStoredTenantId(tenantId);
      setCafes([]);
      setActiveCafeIdState(null);
      if (typeof window !== 'undefined') {
        localStorage.removeItem('cl_active_cafe_id');
      }
      loadCafesForTenant(tenantId);
    },
    [loadCafesForTenant],
  );

  const setActiveCafeId = useCallback((cafeId: string) => {
    setActiveCafeIdState(cafeId);
    localStorage.setItem('cl_active_cafe_id', cafeId);
  }, []);

  const login = async (identifier: string, password: string) => {
    await apiRequest<AuthResponse>('/auth/login', {
      method: 'POST',
      body: { identifier, password, deviceInfo: 'Cafe Loyalty Web Dashboard' },
      skipAuth: true,
    });
    await refreshSession();
  };

  const register = async (payload: {
    fullName: string;
    email?: string;
    phone?: string;
    password: string;
  }) => {
    await apiRequest<AuthResponse>('/auth/register', {
      method: 'POST',
      body: { ...payload, deviceInfo: 'Cafe Loyalty Web Dashboard' },
      skipAuth: true,
    });
    await refreshSession();
  };

  const logout = async () => {
    try {
      await apiRequest('/auth/logout', {
        method: 'POST',
        body: {},
      });
    } catch {
      // ignore logout error — always clear local session state
    } finally {
      cafeLoadSeqRef.current++;
      clearStoredSession();
      setUser(null);
      setActiveTenantIdState(null);
      setCafes([]);
      setActiveCafeIdState(null);
    }
  };

  const activeTenant =
    user?.tenantMemberships?.find((m) => m.tenantId === activeTenantId) ?? null;
  const activeCafe = cafes.find((c) => c.id === activeCafeId) ?? cafes[0] ?? null;

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        activeTenantId,
        activeTenant,
        cafes,
        activeCafe,
        setActiveTenantId,
        setActiveCafeId,
        refreshSession,
        login,
        register,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
