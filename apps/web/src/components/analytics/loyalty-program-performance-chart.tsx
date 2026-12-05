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
import type { LoyaltyProgramPerformanceItem } from '@/types/dashboard';

export interface LoyaltyProgramPerformanceChartProps {
  data: readonly LoyaltyProgramPerformanceItem[];
}

export function LoyaltyProgramPerformanceChart({
  data,
}: LoyaltyProgramPerformanceChartProps) {
  const { t, locale } = useAppPreferences();

  // Monetary `revenue` is intentionally omitted because backend aggregates without currency grouping.
  const chartData = useMemo(
    () =>
      data.map((program) => ({
        programId: program.programId,
        shortName: truncateChartLabel(program.name),
        fullName: program.name,
        qualifyingPurchases:
          typeof program.qualifyingPurchases === 'number'
            ? program.qualifyingPurchases
            : undefined,
        pointsEarned:
          typeof program.pointsEarned === 'number'
            ? program.pointsEarned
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
                {t('برنامج الولاء', 'Loyalty Program')}
              </th>
              <th className="px-3 py-2 text-start font-semibold">
                {t('النوع', 'Type')}
              </th>
              <th className="px-3 py-2 text-start font-semibold">
                {t('المشتريات المؤهلة', 'Qualifying Purchases')}
              </th>
              <th className="px-3 py-2 text-start font-semibold">
                {t('النقاط المكتسبة', 'Points Earned')}
              </th>
              <th className="px-3 py-2 text-start font-semibold">
                {t('الحالة', 'Status')}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {data.map((program) => (
              <tr key={program.programId} className="hover:bg-[var(--bg)]/50">
                <td className="px-3 py-2">
                  <div className="font-semibold text-[var(--text-primary)]">
                    {program.name}
                  </div>
                  {program.cafeName && (
                    <div className="text-[11px] text-[var(--text-secondary)]">
                      {program.cafeName}
                    </div>
                  )}
                </td>
                <td className="px-3 py-2">
                  {program.type ? <StatusBadge status={program.type} /> : '—'}
                </td>
                <td className="px-3 py-2 font-medium text-[var(--text-primary)]">
                  {typeof program.qualifyingPurchases === 'number'
                    ? formatIntegerCount(program.qualifyingPurchases, locale)
                    : '—'}
                </td>
                <td className="px-3 py-2 font-medium text-[var(--text-primary)]">
                  {typeof program.pointsEarned === 'number'
                    ? formatIntegerCount(program.pointsEarned, locale)
                    : '—'}
                </td>
                <td className="px-3 py-2">
                  {program.status ? (
                    <StatusBadge status={program.status} />
                  ) : (
                    '—'
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    ) : null;

  return (
    <AnalyticsChartCard
      testId="chart-loyalty-program-performance"
      title={t('أداء برامج الولاء', 'Loyalty Program Performance')}
      subtitle={t(
        'عدد المشتريات المؤهلة والنقاط المكتسبة لكل برنامج ولاء',
        'Qualifying purchases and points earned per loyalty program',
      )}
      badge={t('المشتريات والنقاط', 'Purchases & Points')}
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
            yAxisId="purchases"
            allowDecimals={false}
            tick={ANALYTICS_AXIS_TICK_STYLE}
            stroke="var(--border)"
            tickLine={false}
            width={40}
          />
          <YAxis
            yAxisId="points"
            orientation="right"
            allowDecimals={false}
            tick={ANALYTICS_AXIS_TICK_STYLE}
            stroke="var(--border)"
            tickLine={false}
            width={48}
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
            yAxisId="purchases"
            dataKey="qualifyingPurchases"
            name={t('المشتريات المؤهلة', 'Qualifying Purchases')}
            fill="var(--primary)"
            radius={[6, 6, 0, 0]}
            isAnimationActive={false}
          />
          <Bar
            yAxisId="points"
            dataKey="pointsEarned"
            name={t('النقاط المكتسبة', 'Points Earned')}
            fill="var(--accent)"
            radius={[6, 6, 0, 0]}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </AnalyticsChartCard>
  );
}
