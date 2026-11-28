'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  CheckCircle2,
  Gift,
  QrCode,
  Receipt,
  Users,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Button,
  EmptyState,
  LoadingSkeleton,
  PageHeader,
  StatCard,
  StatusBadge,
} from '@/components/ui/primitives';
import { useAppPreferences } from '@/providers/app-provider';
import { useAuth } from '@/providers/auth-provider';
import { apiRequest } from '@/services/api';
import {
  CafeVisitStats,
  PaginatedResponse,
  PurchaseItem,
  RewardItem,
} from '@/types/api';

export default function DashboardOverviewPage() {
  const { t } = useAppPreferences();
  const { activeCafe, activeTenantId, activeTenant } = useAuth();

  const [loading, setLoading] = useState(true);
  const [visitStats, setVisitStats] = useState<CafeVisitStats | null>(null);
  const [membersCount, setMembersCount] = useState(0);
  const [recentPurchases, setRecentPurchases] = useState<PurchaseItem[]>([]);
  const [totalPurchases, setTotalPurchases] = useState(0);
  const [activeRewardsCount, setActiveRewardsCount] = useState(0);

  useEffect(() => {
    if (!activeCafe || !activeTenantId) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);

    const canViewStats =
      activeTenant?.role === 'OWNER' || activeTenant?.role === 'MANAGER';

    Promise.all([
      canViewStats
        ? apiRequest<CafeVisitStats>(`/visits/stats/cafe/${activeCafe.id}`).catch(
            () => null,
          )
        : Promise.resolve(null),
      apiRequest<PaginatedResponse<unknown>>(
        `/memberships/cafe/${activeCafe.id}?limit=1`,
      ).catch(() => ({ data: [], meta: { total: 0, page: 1, limit: 1, totalPages: 0 } })),
      apiRequest<PaginatedResponse<PurchaseItem>>(
        `/purchases/cafe/${activeCafe.id}?limit=5`,
      ).catch(() => ({ data: [], meta: { total: 0, page: 1, limit: 5, totalPages: 0 } })),
      apiRequest<PaginatedResponse<RewardItem>>(
        `/rewards/cafe/${activeCafe.id}?limit=50`,
      ).catch(() => ({ data: [], meta: { total: 0, page: 1, limit: 50, totalPages: 0 } })),
    ]).then(([stats, members, purchases, rewards]) => {
      if (cancelled) return;
      setVisitStats(stats);
      setMembersCount(members.meta.total);
      setRecentPurchases(purchases.data);
      setTotalPurchases(purchases.meta.total);
      setActiveRewardsCount(
        rewards.data.filter((r) => r.status === 'ACTIVE').length,
      );
      setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [activeCafe, activeTenantId, activeTenant?.role]);

  if (!activeCafe) {
    return (
      <EmptyState
        title={t('لا يوجد كافيه نشط بعد', 'No Active Cafe Yet')}
        description={t(
          'أنشئ كافيهك الأول للبدء في استقبال العملاء وإدارة برنامج الولاء.',
          'Create your first cafe to start tracking customers, visits, and rewards.',
        )}
        action={
          <Link href="/dashboard/branches">
            <Button>{t('إدارة الكافيه والفروع', 'Manage Cafe & Branches')}</Button>
          </Link>
        }
      />
    );
  }

  return (
    <div>
      <PageHeader
        title={t('نظرة عامة على الأداء', 'Cafe Overview')}
        subtitle={t(
          `ملخص نشاط ${activeCafe.name} — الزيارات، الأعضاء، والمشتريات`,
          `Live summary for ${activeCafe.name} — visits, members, and purchases`,
        )}
        action={
          <>
            <Link href="/dashboard/qr">
              <Button variant="secondary" size="sm">
                <QrCode className="h-4 w-4" />
                <span>{t('رمز QR الفرع', 'Branch QR')}</span>
              </Button>
            </Link>
            <Link href="/dashboard/purchases">
              <Button size="sm">
                <Receipt className="h-4 w-4" />
                <span>{t('تسجيل عملية شراء', 'Record Purchase')}</span>
              </Button>
            </Link>
          </>
        }
      />

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : (
        <div className="space-y-6">
          {/* KPI Cards */}
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard
              label={t('إجمالي الأعضاء', 'Total Members')}
              value={membersCount}
              subtext={t('عملاء مسجلين في الكافيه', 'Joined cafe members')}
              icon={<Users className="h-5 w-5" />}
            />
            <StatCard
              label={t('الزيارات المؤكدة', 'Confirmed Visits')}
              value={visitStats?.totalConfirmedVisits ?? 0}
              subtext={t(
                `${visitStats?.totalInitiatedVisits ?? 0} زيارة مبدئية`,
                `${visitStats?.totalInitiatedVisits ?? 0} initiated total`,
              )}
              icon={<CheckCircle2 className="h-5 w-5" />}
            />
            <StatCard
              label={t('إجمالي المشتريات', 'Total Purchases')}
              value={totalPurchases}
              subtext={t('عمليات شراء مسجلة', 'Recorded transactions')}
              icon={<Receipt className="h-5 w-5" />}
            />
            <StatCard
              label={t('المكافآت النشطة', 'Active Rewards')}
              value={activeRewardsCount}
              subtext={t('متاحة للاستبدال الآن', 'Available to redeem')}
              icon={<Gift className="h-5 w-5" />}
            />
          </div>

          <div className="grid gap-6 lg:grid-cols-5">
            {/* Branch Visits Chart */}
            <div className="rounded-[20px] border border-[var(--border)] bg-[var(--surface)] p-5 lg:col-span-3">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold">
                    {t('الزيارات حسب الفرع', 'Visits by Branch')}
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {t(
                      'مقارنة الزيارات المبدئية والمؤكدة من الكاشير',
                      'Initiated scans vs cashier-confirmed visits',
                    )}
                  </p>
                </div>
              </div>

              {visitStats && visitStats.visitsByBranch.length > 0 ? (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={visitStats.visitsByBranch}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                      <XAxis dataKey="branchName" tick={{ fontSize: 12 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                      <Tooltip />
                      <Bar
                        dataKey="initiatedVisits"
                        name={t('مبدئية', 'Initiated')}
                        fill="#D9A86C"
                        radius={[6, 6, 0, 0]}
                      />
                      <Bar
                        dataKey="confirmedVisits"
                        name={t('مؤكدة', 'Confirmed')}
                        fill="#3B2A22"
                        radius={[6, 6, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="flex h-52 items-center justify-center text-sm text-[var(--text-secondary)]">
                  {t('لا توجد بيانات زيارات بعد', 'No visit data recorded yet')}
                </div>
              )}
            </div>

            {/* Recent Purchases */}
            <div className="rounded-[20px] border border-[var(--border)] bg-[var(--surface)] p-5 lg:col-span-2">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-base font-bold">
                  {t('أحدث المشتريات', 'Recent Purchases')}
                </h2>
                <Link
                  href="/dashboard/purchases"
                  className="text-xs font-semibold text-[var(--primary)] hover:underline"
                >
                  {t('عرض الكل', 'View all')}
                </Link>
              </div>

              {recentPurchases.length === 0 ? (
                <p className="py-10 text-center text-sm text-[var(--text-secondary)]">
                  {t('لا توجد مشتريات مسجلة بعد', 'No purchases recorded yet')}
                </p>
              ) : (
                <div className="space-y-3">
                  {recentPurchases.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between rounded-[14px] border border-[var(--border)] bg-[var(--bg)] px-3.5 py-3"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold">
                          {p.customer?.fullName ?? t('عميل', 'Customer')}
                        </p>
                        <p className="text-xs text-[var(--text-secondary)]">
                          {p.branch?.name} ·{' '}
                          {new Date(p.createdAt).toLocaleDateString()}
                        </p>
                      </div>
                      <div className="text-end">
                        <p className="text-sm font-bold">
                          {p.netEligibleAmount} {p.currency}
                        </p>
                        <StatusBadge status={p.status} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
