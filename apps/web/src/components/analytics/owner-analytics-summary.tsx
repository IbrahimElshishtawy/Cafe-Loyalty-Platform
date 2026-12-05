'use client';

import React from 'react';
import {
  Award,
  Gift,
  Info,
  Receipt,
  RotateCcw,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import { StatCard } from '@/components/ui/primitives';
import { formatIntegerCount } from '@/lib/format-utils';
import { useAppPreferences } from '@/providers/app-provider';
import type { AnalyticsSummaryDto } from '@/types/dashboard';

export interface OwnerAnalyticsSummaryProps {
  summary: Partial<AnalyticsSummaryDto> | null | undefined;
}

export function OwnerAnalyticsSummary({ summary }: OwnerAnalyticsSummaryProps) {
  const { t, locale } = useAppPreferences();

  const formatMetric = (value: unknown): string => {
    if (typeof value === 'number' && Number.isFinite(value)) {
      return formatIntegerCount(value, locale);
    }
    return '—';
  };

  // Exact non-monetary fields from `AnalyticsSummaryDto`.
  // `totalRevenue` and `totalRefundedAmount` are intentionally omitted because
  // `GET /dashboard/analytics` aggregates amounts without currency grouping.
  const cards = [
    {
      key: 'completedPurchases',
      label: t('المشتريات المكتملة', 'Completed Purchases'),
      value: formatMetric(summary?.completedPurchases),
      icon: <Receipt className="h-5 w-5" aria-hidden="true" />,
    },
    {
      key: 'refundedPurchases',
      label: t('المشتريات المستردة', 'Refunded Purchases'),
      value: formatMetric(summary?.refundedPurchases),
      icon: <RotateCcw className="h-5 w-5" aria-hidden="true" />,
    },
    {
      key: 'newCustomers',
      label: t('العملاء الجدد', 'New Customers'),
      value: formatMetric(summary?.newCustomers),
      icon: <UserPlus className="h-5 w-5" aria-hidden="true" />,
    },
    {
      key: 'pointsEarned',
      label: t('النقاط المكتسبة', 'Points Earned'),
      value: formatMetric(summary?.pointsEarned),
      icon: <Sparkles className="h-5 w-5" aria-hidden="true" />,
    },
    {
      key: 'pointsRedeemed',
      label: t('النقاط المستبدلة', 'Points Redeemed'),
      value: formatMetric(summary?.pointsRedeemed),
      icon: <Award className="h-5 w-5" aria-hidden="true" />,
    },
    {
      key: 'rewardRedemptions',
      label: t('استبدالات المكافآت', 'Reward Redemptions'),
      value: formatMetric(summary?.rewardRedemptions),
      icon: <Gift className="h-5 w-5" aria-hidden="true" />,
    },
  ];

  return (
    <section
      aria-label={t('ملخص التحليلات', 'Analytics Summary')}
      data-testid="owner-analytics-summary"
      className="space-y-3"
    >
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((card) => (
          <div key={card.key} data-testid={`summary-card-${card.key}`}>
            <StatCard label={card.label} value={card.value} icon={card.icon} />
          </div>
        ))}
      </div>

      <div
        data-testid="analytics-currency-safety-notice"
        className="flex items-start gap-2.5 rounded-[14px] border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-xs text-[var(--text-secondary)]"
      >
        <Info
          className="mt-0.5 h-4 w-4 shrink-0 text-[var(--primary)]"
          aria-hidden="true"
        />
        <p>
          {t(
            'حماية دقة العملات: لا يتم عرض إجماليات الإيرادات أو المبالغ المستردة المجمّعة هنا لأن استجابة التحليلات لا تجمّع المبالغ حسب العملة، وذلك لتجنب دمج عملات مختلفة في رقم واحد.',
            'Currency safety: Aggregate revenue and refunded monetary totals are omitted here because the analytics endpoint does not currently group monetary sums by currency, preventing multi-currency aggregation errors.',
          )}
        </p>
      </div>
    </section>
  );
}
