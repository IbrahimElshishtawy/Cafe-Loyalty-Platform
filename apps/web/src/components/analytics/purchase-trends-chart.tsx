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
  formatAnalyticsBucket,
} from '@/components/analytics/analytics-chart-card';
import { formatIntegerCount } from '@/lib/format-utils';
import { useAppPreferences } from '@/providers/app-provider';
import type {
  AnalyticsGranularity,
  PurchaseTrendPoint,
} from '@/types/dashboard';

export interface PurchaseTrendsChartProps {
  data: readonly PurchaseTrendPoint[];
  granularity?: AnalyticsGranularity;
}

export function PurchaseTrendsChart({
  data,
  granularity,
}: PurchaseTrendsChartProps) {
  const { t, locale } = useAppPreferences();

  // Only plot verified non-monetary purchase counts; revenue/refundedAmount lack currency grouping.
  const chartData = useMemo(
    () =>
      data.map((point) => ({
        bucket: point.bucket,
        label: formatAnalyticsBucket(point.bucket, granularity, locale),
        completedPurchases:
          typeof point.completedPurchases === 'number'
            ? point.completedPurchases
            : undefined,
        refundedPurchases:
          typeof point.refundedPurchases === 'number'
            ? point.refundedPurchases
            : undefined,
      })),
    [data, granularity, locale],
  );

  const completedLabel = t('مشتريات مكتملة', 'Completed Purchases');
  const refundedLabel = t('مشتريات مستردة', 'Refunded Purchases');

  return (
    <AnalyticsChartCard
      testId="chart-purchase-trends"
      title={t('اتجاهات المشتريات', 'Purchase Trends')}
      subtitle={t(
        'عدد عمليات الشراء المكتملة والمستردة لكل فترة زمنية',
        'Completed and refunded purchase counts per time bucket',
      )}
      badge={t('عدد العمليات', 'Purchase Counts')}
      isEmpty={chartData.length === 0}
    >
      <ResponsiveContainer width="100%" height={ANALYTICS_CHART_HEIGHT}>
        <BarChart
          data={chartData}
          margin={{ top: 8, right: 12, left: 0, bottom: 4 }}
        >
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
          <XAxis
            dataKey="label"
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
            formatter={(value: unknown, name: string) => [
              typeof value === 'number' ? formatIntegerCount(value, locale) : '—',
              name,
            ]}
          />
          <Legend wrapperStyle={{ fontSize: '12px' }} />
          <Bar
            dataKey="completedPurchases"
            name={completedLabel}
            fill="var(--primary)"
            radius={[6, 6, 0, 0]}
            isAnimationActive={false}
          />
          <Bar
            dataKey="refundedPurchases"
            name={refundedLabel}
            fill="var(--error)"
            radius={[6, 6, 0, 0]}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </AnalyticsChartCard>
  );
}
