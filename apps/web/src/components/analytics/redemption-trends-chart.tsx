'use client';

import React, { useMemo } from 'react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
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
  RewardRedemptionTrendPoint,
} from '@/types/dashboard';

export interface RedemptionTrendsChartProps {
  data: readonly RewardRedemptionTrendPoint[];
  granularity?: AnalyticsGranularity;
}

export function RedemptionTrendsChart({
  data,
  granularity,
}: RedemptionTrendsChartProps) {
  const { t, locale } = useAppPreferences();

  const chartData = useMemo(
    () =>
      data.map((point) => ({
        bucket: point.bucket,
        label: formatAnalyticsBucket(point.bucket, granularity, locale),
        redemptionsCount:
          typeof point.redemptionsCount === 'number'
            ? point.redemptionsCount
            : undefined,
        pointsSpent:
          typeof point.pointsSpent === 'number' ? point.pointsSpent : undefined,
      })),
    [data, granularity, locale],
  );

  return (
    <AnalyticsChartCard
      testId="chart-redemption-trends"
      title={t('اتجاهات استبدال المكافآت', 'Reward Redemption Trends')}
      subtitle={t(
        'عدد الاستبدالات المكتملة والنقاط المستهلكة لكل فترة',
        'Completed redemptions count and points spent per bucket',
      )}
      badge={t('الاستبدالات والنقاط', 'Count & Points')}
      isEmpty={chartData.length === 0}
    >
      <ResponsiveContainer width="100%" height={ANALYTICS_CHART_HEIGHT}>
        <ComposedChart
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
            yAxisId="count"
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
            formatter={(value: unknown, name: string) => [
              typeof value === 'number' ? formatIntegerCount(value, locale) : '—',
              name,
            ]}
          />
          <Legend wrapperStyle={{ fontSize: '12px' }} />
          <Bar
            yAxisId="count"
            dataKey="redemptionsCount"
            name={t('عدد الاستبدالات', 'Redemptions')}
            fill="var(--primary)"
            radius={[6, 6, 0, 0]}
            isAnimationActive={false}
          />
          <Line
            yAxisId="points"
            type="monotone"
            dataKey="pointsSpent"
            name={t('النقاط المستهلكة', 'Points Spent')}
            stroke="var(--accent)"
            strokeWidth={2}
            dot={{ r: 3 }}
            isAnimationActive={false}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </AnalyticsChartCard>
  );
}
