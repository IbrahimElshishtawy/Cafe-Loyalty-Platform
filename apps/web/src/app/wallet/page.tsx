'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Coffee,
  Gift,
  Globe,
  History,
  Loader2,
  LogOut,
  MapPin,
  Sparkles,
  Wallet,
} from 'lucide-react';
import { useAppPreferences } from '@/providers/app-provider';
import { apiRequest } from '@/services/api';
import {
  CustomerLoyaltyStatus,
  CustomerSessionState,
  PaginatedResponse,
} from '@/types/api';

interface MembershipSummary {
  id: string;
  cafeId: string;
  membershipNumber: string;
  status: string;
  joinedAt: string;
  cafe: { id: string; name: string; logoUrl: string | null; status: string };
}

interface LoyaltyTxItem {
  id: string;
  transactionType: string;
  points: number;
  balanceAfter: number;
  description: string | null;
  createdAt: string;
}

interface VisitItem {
  id: string;
  status: string;
  source: string;
  confirmedAt: string | null;
  initiatedAt: string;
  pointsAwarded?: number;
  cafe: { id: string; name: string };
  branch: { id: string; name: string };
}

interface AvailableRewardItem {
  id: string;
  name: string;
  description: string | null;
  pointsRequired: number;
  requiredVisits: number | null;
  eligible: boolean;
}

export default function CustomerWalletPage() {
  const { locale, toggleLocale, t } = useAppPreferences();

  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<CustomerSessionState | null>(null);
  const [memberships, setMemberships] = useState<MembershipSummary[]>([]);
  const [selectedCafeId, setSelectedCafeId] = useState<string>('');
  const [status, setStatus] = useState<CustomerLoyaltyStatus | null>(null);
  const [pointsLedger, setPointsLedger] = useState<LoyaltyTxItem[]>([]);
  const [visits, setVisits] = useState<VisitItem[]>([]);
  const [rewards, setRewards] = useState<AvailableRewardItem[]>([]);
  const [activeTab, setActiveTab] = useState<'rewards' | 'points' | 'visits'>(
    'rewards',
  );
  const [detailLoading, setDetailLoading] = useState(false);

  const loadWallet = useCallback(async () => {
    setLoading(true);
    try {
      const sess = await apiRequest<CustomerSessionState>(
        '/customer-auth/session',
        { skipAuth: true },
      );
      setSession(sess);

      if (!sess.authenticated) {
        setMemberships([]);
        setLoading(false);
        return;
      }

      const [memRes, visitRes] = await Promise.all([
        apiRequest<PaginatedResponse<MembershipSummary>>('/memberships/me?limit=50', {
          skipAuth: true,
        }),
        apiRequest<PaginatedResponse<VisitItem>>('/visits/me?limit=25', {
          skipAuth: true,
        }),
      ]);

      setMemberships(memRes.data);
      setVisits(visitRes.data);
      if (memRes.data.length > 0) {
        setSelectedCafeId((prev) =>
          prev && memRes.data.some((m) => m.cafeId === prev)
            ? prev
            : memRes.data[0].cafeId,
        );
      }
    } catch {
      setSession({
        authenticated: false,
        isPreSession: false,
        customer: null,
        expiresAt: null,
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadWallet();
  }, [loadWallet]);

  useEffect(() => {
    if (!selectedCafeId || !session?.authenticated) return;
    let cancelled = false;
    setDetailLoading(true);

    Promise.all([
      apiRequest<CustomerLoyaltyStatus>(`/loyalty/status/cafe/${selectedCafeId}`, {
        skipAuth: true,
      }),
      apiRequest<{ pointsLedger: PaginatedResponse<LoyaltyTxItem> }>(
        `/loyalty/transactions/cafe/${selectedCafeId}?limit=20`,
        { skipAuth: true },
      ),
      apiRequest<{ rewards: AvailableRewardItem[] }>(
        `/rewards/available/cafe/${selectedCafeId}`,
        { skipAuth: true },
      ),
    ])
      .then(([st, hist, rew]) => {
        if (cancelled) return;
        setStatus(st);
        setPointsLedger(hist.pointsLedger.data);
        setRewards(rew.rewards ?? []);
      })
      .catch(() => {
        if (cancelled) return;
        setStatus(null);
        setPointsLedger([]);
        setRewards([]);
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedCafeId, session?.authenticated]);

  const handleLogout = async () => {
    try {
      await apiRequest('/customer-auth/logout', {
        method: 'POST',
        body: {},
        skipAuth: true,
      });
    } finally {
      setSession({
        authenticated: false,
        isPreSession: false,
        customer: null,
        expiresAt: null,
      });
      setMemberships([]);
      setStatus(null);
    }
  };

  const cafeVisits = visits.filter((v) => v.cafe.id === selectedCafeId);

  return (
    <div className="min-h-screen bg-[var(--bg)] px-4 py-6 text-[var(--text)]">
      <div className="mx-auto max-w-lg">
        {/* Header */}
        <div className="mb-5 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-amber-600 text-white">
              <Wallet className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold">
                {t('محفظة الولاء', 'Loyalty Wallet')}
              </h1>
              {session?.customer?.displayName && (
                <p className="text-xs text-[var(--text-secondary)]">
                  {session.customer.displayName}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleLocale}
              className="inline-flex items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-semibold"
            >
              <Globe className="h-3.5 w-3.5" />
              <span>{locale === 'ar' ? 'EN' : 'عربي'}</span>
            </button>
            {session?.authenticated && (
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-semibold text-rose-600"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>{t('خروج', 'Logout')}</span>
              </button>
            )}
          </div>
        </div>

        {loading ? (
          <div className="flex flex-col items-center py-16">
            <Loader2 className="h-8 w-8 animate-spin text-amber-600" />
          </div>
        ) : !session?.authenticated ? (
          <div className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center">
            <Coffee className="mx-auto mb-3 h-10 w-10 text-amber-600" />
            <h2 className="mb-1 text-lg font-bold">
              {t('لا توجد جلسة نشطة', 'No active customer session')}
            </h2>
            <p className="text-sm text-[var(--text-secondary)]">
              {t(
                'امسح رمز QR داخل أي مقهى مشارك لتسجيل زيارتك والبدء في جمع النقاط.',
                'Scan a QR code at any participating cafe to check in and start earning rewards.',
              )}
            </p>
          </div>
        ) : memberships.length === 0 ? (
          <div className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center">
            <Sparkles className="mx-auto mb-3 h-10 w-10 text-amber-600" />
            <h2 className="mb-1 text-lg font-bold">
              {t('لم تنضم لأي مقهى بعد', 'No cafes joined yet')}
            </h2>
            <p className="text-sm text-[var(--text-secondary)]">
              {t(
                'امسح رمز QR عند زيارتك القادمة لظهور بطاقة الولاء هنا.',
                'Scan a cafe QR code on your next visit to see your loyalty card here.',
              )}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Cafe selector (strictly isolated per cafe) */}
            <div className="flex gap-2 overflow-x-auto pb-1">
              {memberships.map((m) => (
                <button
                  key={m.cafeId}
                  type="button"
                  onClick={() => setSelectedCafeId(m.cafeId)}
                  className={`shrink-0 rounded-2xl border px-4 py-2 text-xs font-semibold transition ${
                    selectedCafeId === m.cafeId
                      ? 'border-amber-600 bg-amber-600 text-white'
                      : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text)]'
                  }`}
                >
                  {m.cafe.name}
                </button>
              ))}
            </div>

            {/* Balance Card */}
            <div className="rounded-3xl bg-gradient-to-br from-amber-600 to-amber-800 p-6 text-white shadow-md">
              {detailLoading || !status ? (
                <div className="flex justify-center py-6">
                  <Loader2 className="h-6 w-6 animate-spin text-white/80" />
                </div>
              ) : (
                <>
                  <div className="mb-4 flex items-center justify-between">
                    <div>
                      <p className="text-xs text-amber-100">
                        {status.activeProgram?.name || t('بطاقة الولاء', 'Loyalty Card')}
                      </p>
                      <h2 className="text-xl font-bold">{status.cafe.name}</h2>
                    </div>
                    <span className="rounded-xl bg-white/15 px-2.5 py-1 font-mono text-[11px]">
                      {status.membership.membershipNumber}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-2xl bg-white/15 p-3">
                      <p className="text-[11px] text-amber-100">
                        {t('الرصيد المتاح', 'Available Points')}
                      </p>
                      <p className="text-2xl font-bold">
                        {status.pointsWallet.currentBalance}
                      </p>
                    </div>
                    <div className="rounded-2xl bg-white/15 p-3">
                      <p className="text-[11px] text-amber-100">
                        {t('الزيارات المؤهلة', 'Qualifying Visits')}
                      </p>
                      <p className="text-2xl font-bold">
                        {status.progress.qualifyingVisitsCount}
                      </p>
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Tabs */}
            <div className="grid grid-cols-3 gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-1.5">
              <button
                type="button"
                onClick={() => setActiveTab('rewards')}
                className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold ${
                  activeTab === 'rewards'
                    ? 'bg-amber-600 text-white'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                <Gift className="h-3.5 w-3.5" />
                <span>{t('المكافآت', 'Rewards')}</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('points')}
                className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold ${
                  activeTab === 'points'
                    ? 'bg-amber-600 text-white'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                <History className="h-3.5 w-3.5" />
                <span>{t('النقاط', 'Points')}</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('visits')}
                className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold ${
                  activeTab === 'visits'
                    ? 'bg-amber-600 text-white'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                <MapPin className="h-3.5 w-3.5" />
                <span>{t('الزيارات', 'Visits')}</span>
              </button>
            </div>

            {/* Tab Content */}
            <div className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-4">
              {activeTab === 'rewards' && (
                <div className="space-y-2.5">
                  {rewards.length === 0 ? (
                    <p className="py-6 text-center text-xs text-[var(--text-secondary)]">
                      {t('لا توجد مكافآت متاحة حالياً في هذا المقهى.', 'No rewards available at this cafe yet.')}
                    </p>
                  ) : (
                    rewards.map((r) => (
                      <div
                        key={r.id}
                        className="flex items-center justify-between rounded-2xl border border-[var(--border)] p-3.5"
                      >
                        <div>
                          <p className="text-sm font-semibold">{r.name}</p>
                          {r.description && (
                            <p className="text-xs text-[var(--text-secondary)]">
                              {r.description}
                            </p>
                          )}
                        </div>
                        <span
                          className={`shrink-0 rounded-xl px-2.5 py-1 text-xs font-bold ${
                            r.eligible
                              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                              : 'bg-[var(--bg)] text-[var(--text-secondary)]'
                          }`}
                        >
                          {r.pointsRequired > 0
                            ? `${r.pointsRequired} ${t('نقطة', 'pts')}`
                            : `${r.requiredVisits ?? 1} ${t('زيارة', 'visits')}`}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}

              {activeTab === 'points' && (
                <div className="space-y-2.5">
                  {pointsLedger.length === 0 ? (
                    <p className="py-6 text-center text-xs text-[var(--text-secondary)]">
                      {t('لا توجد حركات نقاط بعد.', 'No points transactions yet.')}
                    </p>
                  ) : (
                    pointsLedger.map((tx) => (
                      <div
                        key={tx.id}
                        className="flex items-center justify-between rounded-2xl border border-[var(--border)] p-3"
                      >
                        <div>
                          <p className="text-xs font-semibold">
                            {tx.description || tx.transactionType}
                          </p>
                          <p className="text-[11px] text-[var(--text-secondary)]">
                            {new Date(tx.createdAt).toLocaleString()}
                          </p>
                        </div>
                        <span
                          className={`font-mono text-sm font-bold ${
                            tx.points >= 0 ? 'text-emerald-600' : 'text-rose-600'
                          }`}
                        >
                          {tx.points >= 0 ? `+${tx.points}` : tx.points}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}

              {activeTab === 'visits' && (
                <div className="space-y-2.5">
                  {cafeVisits.length === 0 ? (
                    <p className="py-6 text-center text-xs text-[var(--text-secondary)]">
                      {t('لا توجد زيارات مسجلة لهذا المقهى بعد.', 'No visits recorded at this cafe yet.')}
                    </p>
                  ) : (
                    cafeVisits.map((v) => (
                      <div
                        key={v.id}
                        className="flex items-center justify-between rounded-2xl border border-[var(--border)] p-3"
                      >
                        <div>
                          <p className="text-xs font-semibold">{v.branch.name}</p>
                          <p className="text-[11px] text-[var(--text-secondary)]">
                            {new Date(
                              v.confirmedAt || v.initiatedAt,
                            ).toLocaleString()}
                          </p>
                        </div>
                        <span className="rounded-xl bg-emerald-100 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                          {v.status}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
