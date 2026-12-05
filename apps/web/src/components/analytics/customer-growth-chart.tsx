'use client';

import React, { useMemo } from 'react';
import {
  Area,
  AreaChart,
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
  CustomerGrowthPoint,
} from '@/types/dashboard';

export interface CustomerGrowthChartProps {
  data: readonly CustomerGrowthPoint[];
  granularity?: AnalyticsGranularity;
}

export function CustomerGrowthChart({
  data,
  granularity,
}: CustomerGrowthChartProps) {
  const { t, locale } = useAppPreferences();

  const chartData = useMemo(
    () =>
      data.map((point) => ({
        bucket: point.bucket,
        label: formatAnalyticsBucket(point.bucket, granularity, locale),
        newCustomers:
          typeof point.newCustomers === 'number' ? point.newCustomers : undefined,
      })),
    [data, granularity, locale],
  );

  const newCustomersLabel = t('عملاء جدد', 'New Customers');

  return (
    <AnalyticsChartCard
      testId="chart-customer-growth"
      title={t('نمو العملاء', 'Customer Growth')}
      subtitle={t(
        'العضويات الجديدة المنضمة خلال النطاق الزمني المحدد',
        'New customer memberships joined during the selected range',
      )}
      badge={t('عدد العملاء', 'New Memberships')}
      isEmpty={chartData.length === 0}
    >
      <ResponsiveContainer width="100%" height={ANALYTICS_CHART_HEIGHT}>
        <AreaChart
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
          <Area
            type="monotone"
            dataKey="newCustomers"
            name={newCustomersLabel}
            stroke="var(--success)"
            fill="var(--success)"
            fillOpacity={0.18}
            strokeWidth={2}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </AnalyticsChartCard>
  );
}
