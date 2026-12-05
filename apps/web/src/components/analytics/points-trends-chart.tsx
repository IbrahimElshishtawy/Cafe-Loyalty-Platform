'use client';

import React, { useMemo } from 'react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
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
import type { AnalyticsGranularity, PointsTrendPoint } from '@/types/dashboard';

export interface PointsTrendsChartProps {
  data: readonly PointsTrendPoint[];
  granularity?: AnalyticsGranularity;
}

export function PointsTrendsChart({
  data,
  granularity,
}: PointsTrendsChartProps) {
  const { t, locale } = useAppPreferences();

  const chartData = useMemo(
    () =>
      data.map((point) => ({
        bucket: point.bucket,
        label: formatAnalyticsBucket(point.bucket, granularity, locale),
        pointsEarned:
          typeof point.pointsEarned === 'number' ? point.pointsEarned : undefined,
        pointsRedeemed:
          typeof point.pointsRedeemed === 'number'
            ? point.pointsRedeemed
            : undefined,
        pointsExpired:
          typeof point.pointsExpired === 'number'
            ? point.pointsExpired
            : undefined,
        pointsRefunded:
          typeof point.pointsRefunded === 'number'
            ? point.pointsRefunded
            : undefined,
      })),
    [data, granularity, locale],
  );

  return (
    <AnalyticsChartCard
      testId="chart-points-trends"
      title={t('اتجاهات النقاط', 'Points Trends')}
      subtitle={t(
        'النقاط المكتسبة والمستبدلة والمنتهية والمستردة لكل فترة',
        'Points earned, redeemed, expired, and refunded per bucket',
      )}
      badge={t('النقاط', 'Points')}
      isEmpty={chartData.length === 0}
    >
      <ResponsiveContainer width="100%" height={ANALYTICS_CHART_HEIGHT}>
        <LineChart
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
          <Line
            type="monotone"
            dataKey="pointsEarned"
            name={t('مكتسبة', 'Earned')}
            stroke="var(--success)"
            strokeWidth={2}
            dot={{ r: 3 }}
            isAnimationActive={false}
          />
          <Line
            type="monotone"
            dataKey="pointsRedeemed"
            name={t('مستبدلة', 'Redeemed')}
            stroke="var(--accent)"
            strokeWidth={2}
            dot={{ r: 3 }}
            isAnimationActive={false}
          />
          <Line
            type="monotone"
            dataKey="pointsExpired"
            name={t('منتهية الصلاحية', 'Expired')}
            stroke="var(--warning)"
            strokeWidth={2}
            dot={{ r: 2 }}
            isAnimationActive={false}
          />
          <Line
            type="monotone"
            dataKey="pointsRefunded"
            name={t('مستردة', 'Refunded')}
            stroke="var(--error)"
            strokeWidth={2}
            dot={{ r: 2 }}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </AnalyticsChartCard>
  );
}
