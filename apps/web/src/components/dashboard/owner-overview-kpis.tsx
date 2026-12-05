'use client';

import React from 'react';
import {
  Award,
  Coffee,
  Coins,
  Gift,
  Receipt,
  Sparkles,
  Store,
  Users,
} from 'lucide-react';
import { StatCard } from '@/components/ui/primitives';
import { formatIntegerCount } from '@/lib/format-utils';
import { useAppPreferences } from '@/providers/app-provider';
import type { OwnerOverviewMetrics } from '@/types/dashboard';

export interface OwnerOverviewKpisProps {
  metrics: OwnerOverviewMetrics;
}

/**
 * Displays verified, currency-safe Owner Overview KPI cards returned by
 * `GET /dashboard/overview`.
 *
 * Currency Safety:
 * `totalRevenue` and `totalRefundedAmount` are intentionally omitted because
 * the backend aggregates `purchase.amount` across all-time purchases without
 * grouping by currency or returning an aggregate currency field.
 */
export function OwnerOverviewKpis({ metrics }: OwnerOverviewKpisProps) {
  const { locale, t } = useAppPreferences();

  const refundSubtext =
    metrics.totalRefunds > 0
      ? t(
          `${formatIntegerCount(metrics.totalRefunds, locale)} عملية مستردة`,
          `${formatIntegerCount(metrics.totalRefunds, locale)} refunded`,
        )
      : t('عمليات شراء مكتملة', 'Completed purchases');

  return (
    <section
      aria-label={t('مؤشرات الأداء الرئيسية', 'Key performance indicators')}
      data-testid="owner-overview-kpis"
      className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
    >
      <StatCard
        label={t('إجمالي الكافيهات', 'Total Cafes')}
        value={formatIntegerCount(metrics.totalCafes, locale)}
        subtext={t('ضمن النطاق المحدد', 'Within selected scope')}
        icon={<Coffee className="h-5 w-5" aria-hidden="true" />}
      />
      <StatCard
        label={t('إجمالي الفروع', 'Total Branches')}
        value={formatIntegerCount(metrics.totalBranches, locale)}
        subtext={t('الفروع المسجلة', 'Registered branches')}
        icon={<Store className="h-5 w-5" aria-hidden="true" />}
      />
      <StatCard
        label={t('إجمالي العملاء', 'Total Customers')}
        value={formatIntegerCount(metrics.totalCustomers, locale)}
        subtext={t('عضويات الولاء', 'Loyalty memberships')}
        icon={<Users className="h-5 w-5" aria-hidden="true" />}
      />
      <StatCard
        label={t('برامج الولاء النشطة', 'Active Loyalty Programs')}
        value={formatIntegerCount(metrics.activeLoyaltyPrograms, locale)}
        subtext={t('برامج مفعّلة حالياً', 'Currently active programs')}
        icon={<Sparkles className="h-5 w-5" aria-hidden="true" />}
      />
      <StatCard
        label={t('النقاط الممنوحة', 'Total Points Issued')}
        value={formatIntegerCount(metrics.totalPointsIssued, locale)}
        subtext={t('إجمالي النقاط المكتسبة', 'Cumulative earned points')}
        icon={<Coins className="h-5 w-5" aria-hidden="true" />}
      />
      <StatCard
        label={t('النقاط المستبدلة', 'Total Points Redeemed')}
        value={formatIntegerCount(metrics.totalPointsRedeemed, locale)}
        subtext={t('إجمالي النقاط المستخدمة', 'Cumulative redeemed points')}
        icon={<Award className="h-5 w-5" aria-hidden="true" />}
      />
      <StatCard
        label={t('المكافآت النشطة', 'Active Rewards')}
        value={formatIntegerCount(metrics.totalActiveRewards, locale)}
        subtext={t('متاحة للاستبدال الآن', 'Available to redeem')}
        icon={<Gift className="h-5 w-5" aria-hidden="true" />}
      />
      <StatCard
        label={t('إجمالي المشتريات', 'Total Purchases')}
        value={formatIntegerCount(metrics.totalPurchases, locale)}
        subtext={refundSubtext}
        icon={<Receipt className="h-5 w-5" aria-hidden="true" />}
      />
    </section>
  );
}
