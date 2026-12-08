'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { usePathname, useRouter } from 'next/navigation';
import {
  apiRequest,
  clearStoredSession,
  getStoredTokens,
  onSessionExpired,
  resetSessionExpiredFlag,
  setStoredTenantId,
} from '@/services/api';
import {
  EffectiveRole,
  getActiveMemberships,
  getEffectiveRole,
  isBranchLockedManager,
  isCashier as checkIsCashier,
  isManager as checkIsManager,
  isOwner as checkIsOwner,
  isPlatformAdmin as checkIsPlatformAdmin,
  isTenantWideManager,
} from '@/lib/permissions';
import {
  AuthResponse,
  BranchItem,
  CafeItem,
  PaginatedResponse,
  TenantMembershipSummary,
  UserProfile,
} from '@/types/api';

const PUBLIC_OR_CUSTOMER_PREFIXES = [
  '/login',
  '/register',
  '/unauthorized',
  '/wallet',
  '/c/',
];

function isPublicOrCustomerPath(pathname: string | null): boolean {
  if (!pathname || pathname === '/') return true;
  return PUBLIC_OR_CUSTOMER_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(prefix),
  );
}

export interface SessionSnapshot {
  user: UserProfile | null;
  activeTenant: TenantMembershipSummary | null;
}

interface AuthContextValue {
  user: UserProfile | null;
  loading: boolean;
  /** True when the active session expired permanently and AuthProvider is handling the /login?reason=expired redirect. */
  sessionExpired: boolean;
  /** Filtered list of ACTIVE memberships belonging to ACTIVE or TRIAL tenants. */
  activeMemberships: TenantMembershipSummary[];
  activeTenantId: string | null;
  activeTenant: TenantMembershipSummary | null;
  cafes: CafeItem[];
  /** Explicit cafe filter (`null` represents "All Cafes" for Owners where supported). */
  selectedCafeId: string | null;
  /** Operational active cafe (falls back to first cafe when `selectedCafeId` is `null`). */
  activeCafe: CafeItem | null;
  branches: BranchItem[];
  /** Effective branch ID: locked to `assignedBranchId` for branch-assigned managers. */
  activeBranchId: string | null;
  /** Non-null when the active membership is a branch-assigned manager. */
  assignedBranchId: string | null;
  effectiveRole: EffectiveRole;
  isPlatformAdmin: boolean;
  isOwner: boolean;
  isManager: boolean;
  isBranchLocked: boolean;
  isTenantWideManager: boolean;
  isCashier: boolean;
  setActiveTenantId: (tenantId: string | null) => void;
  setActiveCafeId: (cafeId: string | null) => void;
  setActiveBranchId: (branchId: string | null) => void;
  clearTenantContext: () => void;
  refreshCafes: (options?: { throwOnError?: boolean }) => Promise<CafeItem[]>;
  refreshSession: () => Promise<SessionSnapshot>;
  login: (identifier: string, password: string) => Promise<SessionSnapshot>;
  register: (payload: {
    fullName: string;
    email?: string;
    phone?: string;
    password: string;
  }) => Promise<SessionSnapshot>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const pathnameRef = useRef<string | null>(pathname);
  pathnameRef.current = pathname;

  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [activeTenantId, setActiveTenantIdState] = useState<string | null>(null);
  const [cafes, setCafes] = useState<CafeItem[]>([]);
  const [selectedCafeId, setSelectedCafeIdState] = useState<string | null>(null);
  const [branches, setBranches] = useState<BranchItem[]>([]);
  const [selectedBranchId, setSelectedBranchIdState] = useState<string | null>(null);

  const contextLoadSeqRef = useRef(0);
  const redirectingExpiredRef = useRef(false);
  const selectedCafeIdRef = useRef<string | null>(selectedCafeId);
  selectedCafeIdRef.current = selectedCafeId;

  const resetLocalState = useCallback(() => {
    contextLoadSeqRef.current++;
    clearStoredSession();
    setUser(null);
    setActiveTenantIdState(null);
    setCafes([]);
    setSelectedCafeIdState(null);
    setBranches([]);
    setSelectedBranchIdState(null);
  }, []);

  const loadBranchesForCafe = useCallback(
    async (
      tenantId: string,
      cafeId: string,
      seq: number,
      lockedBranchId: string | null,
    ) => {
      try {
        const res = await apiRequest<PaginatedResponse<BranchItem>>(
          `/cafes/${cafeId}/branches?limit=50`,
          { tenantId },
        );
        if (seq !== contextLoadSeqRef.current) return;
        setBranches(res.data);

        if (lockedBranchId) {
          setSelectedBranchIdState(lockedBranchId);
          return;
        }

        const savedBranch =
          typeof window !== 'undefined'
            ? localStorage.getItem('cl_active_branch_id')
            : null;
        const matched = res.data.find((b) => b.id === savedBranch) ?? null;
        if (!matched && typeof window !== 'undefined') {
          localStorage.removeItem('cl_active_branch_id');
        }
        setSelectedBranchIdState(matched ? matched.id : null);
      } catch {
        if (seq !== contextLoadSeqRef.current) return;
        setBranches([]);
        setSelectedBranchIdState(lockedBranchId);
      }
    },
    [],
  );

  const loadCafesForTenant = useCallback(
    async (
      tenantId: string,
      membership: TenantMembershipSummary | null,
    ) => {
      const seq = ++contextLoadSeqRef.current;
      const lockedBranchId =
        membership?.role === 'MANAGER' && membership.branchId
          ? membership.branchId
          : null;

      try {
        const res = await apiRequest<PaginatedResponse<CafeItem>>(
          '/cafes?limit=50',
          { tenantId },
        );
        if (seq !== contextLoadSeqRef.current) return;
        setCafes(res.data);

        const savedCafe =
          typeof window !== 'undefined'
            ? localStorage.getItem('cl_active_cafe_id')
            : null;
        const matched =
          res.data.find((c) => c.id === savedCafe && c.status === 'ACTIVE') ??
          res.data.find((c) => c.status === 'ACTIVE') ??
          null;

        if (matched) {
          setSelectedCafeIdState(matched.id);
          if (typeof window !== 'undefined') {
            localStorage.setItem('cl_active_cafe_id', matched.id);
          }
          await loadBranchesForCafe(tenantId, matched.id, seq, lockedBranchId);
        } else {
          setSelectedCafeIdState(null);
          setBranches([]);
          setSelectedBranchIdState(lockedBranchId);
          if (typeof window !== 'undefined') {
            localStorage.removeItem('cl_active_cafe_id');
            localStorage.removeItem('cl_active_branch_id');
          }
        }
      } catch {
        if (seq !== contextLoadSeqRef.current) return;
        setCafes([]);
        setSelectedCafeIdState(null);
        setBranches([]);
        setSelectedBranchIdState(lockedBranchId);
      }
    },
    [loadBranchesForCafe],
  );

  const refreshSession = useCallback(async (): Promise<SessionSnapshot> => {
    const { tenantId: storedTenant } = getStoredTokens();

    try {
      const profile = await apiRequest<UserProfile>('/auth/me', {
        suppressSessionExpired: true,
        tenantId: null,
      });
      redirectingExpiredRef.current = false;
      setSessionExpired(false);
      resetSessionExpiredFlag();
      setUser(profile);

      // Platform Admins never inherit a stale tenant context by default.
      if (profile.platformRole === 'SUPER_ADMIN') {
        contextLoadSeqRef.current++;
        setActiveTenantIdState(null);
        setStoredTenantId(null);
        setCafes([]);
        setSelectedCafeIdState(null);
        setBranches([]);
        setSelectedBranchIdState(null);
        return { user: profile, activeTenant: null };
      }

      const eligibleMemberships = getActiveMemberships(profile.tenantMemberships);
      const chosenMembership =
        eligibleMemberships.find((m) => m.tenantId === storedTenant) ??
        eligibleMemberships[0] ??
        null;
      const chosenTenantId = chosenMembership?.tenantId ?? null;

      setActiveTenantIdState(chosenTenantId);
      setStoredTenantId(chosenTenantId);

      if (chosenTenantId) {
        await loadCafesForTenant(chosenTenantId, chosenMembership);
      } else {
        contextLoadSeqRef.current++;
        setCafes([]);
        setSelectedCafeIdState(null);
        setBranches([]);
        setSelectedBranchIdState(null);
      }

      return { user: profile, activeTenant: chosenMembership };
    } catch {
      resetLocalState();
      return { user: null, activeTenant: null };
    } finally {
      setLoading(false);
    }
  }, [loadCafesForTenant, resetLocalState]);

  useEffect(() => {
    refreshSession();
  }, [refreshSession]);

  // Subscribe to permanent session-expiry events from `api.ts`
  useEffect(() => {
    return onSessionExpired(() => {
      resetLocalState();
      setSessionExpired(true);
      setLoading(false);

      const currentPath = pathnameRef.current;
      if (isPublicOrCustomerPath(currentPath) || redirectingExpiredRef.current) {
        return;
      }

      redirectingExpiredRef.current = true;
      router.replace('/login?reason=expired');
    });
  }, [resetLocalState, router]);

  const activeMemberships = useMemo(
    () => getActiveMemberships(user?.tenantMemberships),
    [user?.tenantMemberships],
  );

  const activeTenant = useMemo(
    () =>
      activeMemberships.find((m) => m.tenantId === activeTenantId) ?? null,
    [activeMemberships, activeTenantId],
  );

  const isPlatformAdmin = checkIsPlatformAdmin(user);
  const isOwner = checkIsOwner(user, activeTenant);
  const isManager = checkIsManager(user, activeTenant);
  const isBranchLocked = isBranchLockedManager(user, activeTenant);
  const isTenantWideMgr = isTenantWideManager(user, activeTenant);
  const isCashier = checkIsCashier(user, activeTenant);
  const effectiveRole = getEffectiveRole(user, activeTenant);
  const assignedBranchId = isBranchLocked ? activeTenant?.branchId ?? null : null;

  const clearTenantContext = useCallback(() => {
    contextLoadSeqRef.current++;
    setActiveTenantIdState(null);
    setStoredTenantId(null);
    setCafes([]);
    setSelectedCafeIdState(null);
    setBranches([]);
    setSelectedBranchIdState(null);
    if (typeof window !== 'undefined') {
      localStorage.removeItem('cl_active_cafe_id');
      localStorage.removeItem('cl_active_branch_id');
    }
  }, []);

  /**
   * Refreshes the active tenant's cafe list from the backend without forcing a full
   * `/auth/me` reload or logout/login:
   * - Preserves the current `selectedCafeId` when it remains present and ACTIVE.
   * - Preserves `null` ("All Cafes") for Owners/Platform Admins when already `null`.
   * - Clears dependent branch selection and falls back safely when the previously
   *   selected cafe is removed or no longer ACTIVE.
   */
  const refreshCafes = useCallback(
    async (options?: { throwOnError?: boolean }): Promise<CafeItem[]> => {
      if (!activeTenantId) {
        contextLoadSeqRef.current++;
        setCafes([]);
        setSelectedCafeIdState(null);
        setBranches([]);
        setSelectedBranchIdState(null);
        return [];
      }

      const seq = ++contextLoadSeqRef.current;
      const lockedBranchId = assignedBranchId;

      try {
        const res = await apiRequest<PaginatedResponse<CafeItem>>(
          '/cafes?limit=50',
          { tenantId: activeTenantId },
        );
        if (seq !== contextLoadSeqRef.current) return [];

        setCafes(res.data);

        const currentSelectedId = selectedCafeIdRef.current;

        // Preserve explicit "All Cafes" (`null`) for Owners / Platform Admins.
        if (currentSelectedId === null && (isOwner || isPlatformAdmin)) {
          setBranches([]);
          setSelectedBranchIdState(lockedBranchId);
          if (typeof window !== 'undefined') {
            localStorage.removeItem('cl_active_cafe_id');
            localStorage.removeItem('cl_active_branch_id');
          }
          return res.data;
        }

        const currentCafe = currentSelectedId
          ? res.data.find((c) => c.id === currentSelectedId) ?? null
          : null;

        if (currentCafe && currentCafe.status === 'ACTIVE') {
          // Keep current active cafe selection intact; verify branches against backend.
          await loadBranchesForCafe(
            activeTenantId,
            currentCafe.id,
            seq,
            lockedBranchId,
          );
          return res.data;
        }

        // Previously selected cafe is missing or no longer ACTIVE: clear dependent branch state.
        if (typeof window !== 'undefined') {
          localStorage.removeItem('cl_active_branch_id');
        }
        setBranches([]);
        setSelectedBranchIdState(lockedBranchId);

        const fallback = res.data.find((c) => c.status === 'ACTIVE') ?? null;
        if (fallback) {
          setSelectedCafeIdState(fallback.id);
          if (typeof window !== 'undefined') {
            localStorage.setItem('cl_active_cafe_id', fallback.id);
          }
          await loadBranchesForCafe(
            activeTenantId,
            fallback.id,
            seq,
            lockedBranchId,
          );
        } else {
          setSelectedCafeIdState(null);
          setBranches([]);
          if (typeof window !== 'undefined') {
            localStorage.removeItem('cl_active_cafe_id');
          }
        }

        return res.data;
      } catch (err) {
        if (seq === contextLoadSeqRef.current && options?.throwOnError) {
          throw err;
        }
        return [];
      }
    },
    [
      activeTenantId,
      assignedBranchId,
      isOwner,
      isPlatformAdmin,
      loadBranchesForCafe,
    ],
  );

  const setActiveTenantId = useCallback(
    (tenantId: string | null) => {
      if (!tenantId) {
        clearTenantContext();
        return;
      }

      // Non-SUPER_ADMIN users may only select from their own active memberships.
      const matchedMembership = activeMemberships.find(
        (m) => m.tenantId === tenantId,
      );
      if (!isPlatformAdmin && !matchedMembership) {
        return;
      }

      setActiveTenantIdState(tenantId);
      setStoredTenantId(tenantId);
      setCafes([]);
      setSelectedCafeIdState(null);
      setBranches([]);
      setSelectedBranchIdState(null);
      if (typeof window !== 'undefined') {
        localStorage.removeItem('cl_active_cafe_id');
        localStorage.removeItem('cl_active_branch_id');
      }
      loadCafesForTenant(tenantId, matchedMembership ?? null);
    },
    [activeMemberships, clearTenantContext, isPlatformAdmin, loadCafesForTenant],
  );

  const setActiveCafeId = useCallback(
    (cafeId: string | null) => {
      if (cafeId === null) {
        // Only Owners (and Platform Admins) can select "All Cafes".
        if (!isOwner && !isPlatformAdmin) return;
        setSelectedCafeIdState(null);
        setBranches([]);
        setSelectedBranchIdState(null);
        if (typeof window !== 'undefined') {
          localStorage.removeItem('cl_active_cafe_id');
          localStorage.removeItem('cl_active_branch_id');
        }
        return;
      }

      // Validate that the requested cafe belongs to the currently loaded tenant cafes
      // and is operationally ACTIVE.
      const targetCafe = cafes.find(
        (c) => c.id === cafeId && c.status === 'ACTIVE',
      );
      if (!targetCafe) {
        return;
      }

      // Branch-locked managers cannot switch away from their authorized branch's cafe.
      if (
        isBranchLocked &&
        selectedCafeIdRef.current &&
        cafeId !== selectedCafeIdRef.current
      ) {
        return;
      }

      setSelectedCafeIdState(cafeId);
      // Clear dependent branch state synchronously before loading the new cafe's branches.
      setBranches([]);
      setSelectedBranchIdState(assignedBranchId);
      if (typeof window !== 'undefined') {
        localStorage.setItem('cl_active_cafe_id', cafeId);
        localStorage.removeItem('cl_active_branch_id');
      }

      if (activeTenantId) {
        const seq = ++contextLoadSeqRef.current;
        loadBranchesForCafe(activeTenantId, cafeId, seq, assignedBranchId);
      }
    },
    [
      activeTenantId,
      assignedBranchId,
      cafes,
      isBranchLocked,
      isOwner,
      isPlatformAdmin,
      loadBranchesForCafe,
    ],
  );

  const setActiveBranchId = useCallback(
    (branchId: string | null) => {
      // Branch-locked managers can never override their assigned branch.
      if (isBranchLocked) return;

      if (branchId === null) {
        setSelectedBranchIdState(null);
        if (typeof window !== 'undefined') {
          localStorage.removeItem('cl_active_branch_id');
        }
        return;
      }

      if (!branches.some((b) => b.id === branchId)) {
        return;
      }

      setSelectedBranchIdState(branchId);
      if (typeof window !== 'undefined') {
        localStorage.setItem('cl_active_branch_id', branchId);
      }
    },
    [branches, isBranchLocked],
  );

  const login = async (
    identifier: string,
    password: string,
  ): Promise<SessionSnapshot> => {
    // Clear any prior user/tenant/cafe/branch state before switching accounts.
    resetLocalState();
    setSessionExpired(false);
    resetSessionExpiredFlag();
    redirectingExpiredRef.current = false;

    await apiRequest<AuthResponse>('/auth/login', {
      method: 'POST',
      body: { identifier, password, deviceInfo: 'Cafe Loyalty Web Dashboard' },
      skipAuth: true,
      tenantId: null,
    });

    return refreshSession();
  };

  const register = async (payload: {
    fullName: string;
    email?: string;
    phone?: string;
    password: string;
  }): Promise<SessionSnapshot> => {
    // Clear any prior user/tenant/cafe/branch state before registering a new account.
    resetLocalState();
    setSessionExpired(false);
    resetSessionExpiredFlag();
    redirectingExpiredRef.current = false;

    await apiRequest<AuthResponse>('/auth/register', {
      method: 'POST',
      body: { ...payload, deviceInfo: 'Cafe Loyalty Web Dashboard' },
      skipAuth: true,
      tenantId: null,
    });

    return refreshSession();
  };

  const logout = async () => {
    try {
      await apiRequest('/auth/logout', {
        method: 'POST',
        body: {},
        tenantId: null,
        suppressSessionExpired: true,
      });
    } catch {
      // ignore logout error — always clear local session state
    } finally {
      resetLocalState();
      setSessionExpired(false);
    }
  };

  const activeCafe = selectedCafeId
    ? (cafes.find((c) => c.id === selectedCafeId && c.status === 'ACTIVE') ?? null)
    : null;

  const activeBranchId = isBranchLocked ? assignedBranchId : selectedBranchId;

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        sessionExpired,
        activeMemberships,
        activeTenantId,
        activeTenant,
        cafes,
        selectedCafeId,
        activeCafe,
        branches,
        activeBranchId,
        assignedBranchId,
        effectiveRole,
        isPlatformAdmin,
        isOwner,
        isManager,
        isBranchLocked,
        isTenantWideManager: isTenantWideMgr,
        isCashier,
        setActiveTenantId,
        setActiveCafeId,
        setActiveBranchId,
        clearTenantContext,
        refreshCafes,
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
