'use client';

import React, { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ANALYTICS_AXIS_TICK_STYLE,
  ANALYTICS_CHART_HEIGHT,
  ANALYTICS_TOOLTIP_CONTENT_STYLE,
  ANALYTICS_TOOLTIP_LABEL_STYLE,
  AnalyticsChartCard,
  truncateChartLabel,
} from '@/components/analytics/analytics-chart-card';
import { StatusBadge } from '@/components/ui/primitives';
import { formatIntegerCount } from '@/lib/format-utils';
import { useAppPreferences } from '@/providers/app-provider';
import type { BranchPerformanceItem } from '@/types/dashboard';

export interface BranchPerformanceChartProps {
  data: readonly BranchPerformanceItem[];
}

export function BranchPerformanceChart({ data }: BranchPerformanceChartProps) {
  const { t, locale } = useAppPreferences();

  // Monetary `revenue` is intentionally omitted because backend aggregates across currencies without currency grouping.
  const chartData = useMemo(
    () =>
      data.map((item) => ({
        branchId: item.branchId,
        shortName: truncateChartLabel(item.branchName),
        fullName: item.branchName,
        completedPurchases:
          typeof item.completedPurchases === 'number'
            ? item.completedPurchases
            : undefined,
        confirmedVisits:
          typeof item.confirmedVisits === 'number'
            ? item.confirmedVisits
            : undefined,
        rewardRedemptions:
          typeof item.rewardRedemptions === 'number'
            ? item.rewardRedemptions
            : undefined,
      })),
    [data],
  );

  const footer =
    data.length > 0 ? (
      <div className="overflow-x-auto rounded-[12px] border border-[var(--border)]">
        <table className="w-full text-start text-xs">
          <thead>
            <tr className="border-b border-[var(--border)] bg-[var(--bg)] text-[var(--text-secondary)]">
              <th className="px-3 py-2 text-start font-semibold">
                {t('الفرع', 'Branch')}
              </th>
              <th className="px-3 py-2 text-start font-semibold">
                {t('المشتريات', 'Purchases')}
              </th>
              <th className="px-3 py-2 text-start font-semibold">
                {t('الزيارات', 'Visits')}
              </th>
              <th className="px-3 py-2 text-start font-semibold">
                {t('الاستبدالات', 'Redemptions')}
              </th>
              <th className="px-3 py-2 text-start font-semibold">
                {t('المستردة', 'Refunds')}
              </th>
              <th className="px-3 py-2 text-start font-semibold">
                {t('نقاط مكتسبة / مستبدلة', 'Points Earned / Redeemed')}
              </th>
              <th className="px-3 py-2 text-start font-semibold">
                {t('الحالة', 'Status')}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {data.map((branch) => (
              <tr key={branch.branchId} className="hover:bg-[var(--bg)]/50">
                <td className="px-3 py-2">
                  <div className="font-semibold text-[var(--text-primary)]">
                    {branch.branchName}
                  </div>
                  {branch.cafeName && (
                    <div className="text-[11px] text-[var(--text-secondary)]">
                      {branch.cafeName}
                    </div>
                  )}
                </td>
                <td className="px-3 py-2 font-medium text-[var(--text-primary)]">
                  {typeof branch.completedPurchases === 'number'
                    ? formatIntegerCount(branch.completedPurchases, locale)
                    : '—'}
                </td>
                <td className="px-3 py-2 text-[var(--text-primary)]">
                  {typeof branch.confirmedVisits === 'number'
                    ? formatIntegerCount(branch.confirmedVisits, locale)
                    : '—'}
                </td>
                <td className="px-3 py-2 text-[var(--text-primary)]">
                  {typeof branch.rewardRedemptions === 'number'
                    ? formatIntegerCount(branch.rewardRedemptions, locale)
                    : '—'}
                </td>
                <td className="px-3 py-2 text-[var(--text-secondary)]">
                  {typeof branch.refunds === 'number'
                    ? formatIntegerCount(branch.refunds, locale)
                    : '—'}
                </td>
                <td className="px-3 py-2 text-[var(--text-secondary)]">
                  {typeof branch.pointsEarned === 'number'
                    ? formatIntegerCount(branch.pointsEarned, locale)
                    : '—'}{' '}
                  /{' '}
                  {typeof branch.pointsRedeemed === 'number'
                    ? formatIntegerCount(branch.pointsRedeemed, locale)
                    : '—'}
                </td>
                <td className="px-3 py-2">
                  {branch.status ? <StatusBadge status={branch.status} /> : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    ) : null;

  return (
    <AnalyticsChartCard
      testId="chart-branch-performance"
      title={t('أداء الفروع', 'Branch Performance')}
      subtitle={t(
        'مقارنة المشتريات المكتملة والزيارات المؤكدة واستبدالات المكافآت عبر الفروع',
        'Comparison of completed purchases, confirmed visits, and reward redemptions across branches',
      )}
      badge={t('مقاييس النشاط', 'Activity Counts')}
      isEmpty={chartData.length === 0}
      footer={footer}
    >
      <ResponsiveContainer width="100%" height={ANALYTICS_CHART_HEIGHT}>
        <BarChart
          data={chartData}
          margin={{ top: 8, right: 12, left: 0, bottom: 4 }}
        >
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
          <XAxis
            dataKey="shortName"
            tick={ANALYTICS_AXIS_TICK_STYLE}
            stroke="var(--border)"
            tickLine={false}
          />
          <YAxis
            allowDecimals={false}
            tick={ANALYTICS_AXIS_TICK_STYLE}
            stroke="var(--border)"
            tickLine={false}
            width={40}
          />
          <Tooltip
            contentStyle={ANALYTICS_TOOLTIP_CONTENT_STYLE}
            labelStyle={ANALYTICS_TOOLTIP_LABEL_STYLE}
            labelFormatter={(_label, payload) => {
              const first = payload?.[0]?.payload as
                | { fullName?: string }
                | undefined;
              return first?.fullName ?? String(_label ?? '');
            }}
            formatter={(value: unknown, name: string) => [
              typeof value === 'number' ? formatIntegerCount(value, locale) : '—',
              name,
            ]}
          />
          <Legend wrapperStyle={{ fontSize: '12px' }} />
          <Bar
            dataKey="completedPurchases"
            name={t('مشتريات مكتملة', 'Completed Purchases')}
            fill="var(--primary)"
            radius={[6, 6, 0, 0]}
            isAnimationActive={false}
          />
          <Bar
            dataKey="confirmedVisits"
            name={t('زيارات مؤكدة', 'Confirmed Visits')}
            fill="var(--success)"
            radius={[6, 6, 0, 0]}
            isAnimationActive={false}
          />
          <Bar
            dataKey="rewardRedemptions"
            name={t('استبدالات المكافآت', 'Reward Redemptions')}
            fill="var(--accent)"
            radius={[6, 6, 0, 0]}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </AnalyticsChartCard>
  );
}
