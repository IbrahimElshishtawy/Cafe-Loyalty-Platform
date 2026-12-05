'use client';

import React from 'react';
import { BarChart3 } from 'lucide-react';
import { useAppPreferences } from '@/providers/app-provider';
import type { AppLocale } from '@/lib/format-utils';
import type { AnalyticsGranularity } from '@/types/dashboard';

export const ANALYTICS_CHART_HEIGHT = 280;

export const ANALYTICS_TOOLTIP_CONTENT_STYLE: React.CSSProperties = {
  backgroundColor: 'var(--surface)',
  borderColor: 'var(--border)',
  borderRadius: '12px',
  color: 'var(--text-primary)',
  fontSize: '12px',
  boxShadow: '0 8px 24px rgba(0, 0, 0, 0.12)',
};

export const ANALYTICS_TOOLTIP_LABEL_STYLE: React.CSSProperties = {
  color: 'var(--text-primary)',
  fontWeight: 600,
  marginBottom: '4px',
};

export const ANALYTICS_AXIS_TICK_STYLE = {
  fill: 'var(--text-secondary)',
  fontSize: 11,
};

const BUCKET_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Formats a backend YYYY-MM-DD bucket string without local timezone drift.
 * Preserves the raw bucket if it does not match YYYY-MM-DD.
 */
export function formatAnalyticsBucket(
  bucket: string | null | undefined,
  granularity: AnalyticsGranularity | undefined,
  locale: AppLocale,
): string {
  if (!bucket || typeof bucket !== 'string') return '—';
  const match = BUCKET_DATE_RE.exec(bucket.trim());
  if (!match) return bucket;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utcDate = new Date(Date.UTC(year, month - 1, day));
  if (Number.isNaN(utcDate.getTime())) return bucket;

  const intlLocale = locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US';
  if (granularity === 'month') {
    return new Intl.DateTimeFormat(intlLocale, {
      year: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    }).format(utcDate);
  }

  return new Intl.DateTimeFormat(intlLocale, {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(utcDate);
}

/**
 * Truncates long category axis labels (branch / program names) for mobile readability.
 */
export function truncateChartLabel(value: string, maxLength = 16): string {
  if (value.length <= maxLength) return value;
  return `${value.slice(0, maxLength - 1)}…`;
}

export interface AnalyticsChartCardProps {
  title: string;
  subtitle?: string;
  badge?: string;
  isEmpty: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  testId: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

export function AnalyticsChartCard({
  title,
  subtitle,
  badge,
  isEmpty,
  emptyTitle,
  emptyDescription,
  testId,
  footer,
  children,
}: AnalyticsChartCardProps) {
  const { t } = useAppPreferences();

  return (
    <section
      data-testid={testId}
      aria-label={title}
      className="flex flex-col rounded-[20px] border border-[var(--border)] bg-[var(--surface)] p-5 shadow-xs"
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-base font-bold text-[var(--text-primary)]">
            {title}
          </h2>
          {subtitle && (
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              {subtitle}
            </p>
          )}
        </div>
        {badge && (
          <span className="inline-flex shrink-0 items-center rounded-full border border-[var(--border)] bg-[var(--bg)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
            {badge}
          </span>
        )}
      </div>

      {isEmpty ? (
        <div
          data-testid={`${testId}-empty`}
          className="flex h-[280px] flex-col items-center justify-center rounded-[14px] border border-dashed border-[var(--border)] bg-[var(--bg)]/60 px-4 text-center"
        >
          <BarChart3
            className="mb-2 h-6 w-6 text-[var(--text-secondary)]"
            aria-hidden="true"
          />
          <p className="text-sm font-semibold text-[var(--text-primary)]">
            {emptyTitle ?? t('لا توجد بيانات لهذه الفترة', 'No data for this period')}
          </p>
          <p className="mt-1 max-w-xs text-xs text-[var(--text-secondary)]">
            {emptyDescription ??
              t(
                'جرّب توسيع النطاق الزمني أو تغيير نطاق الكافيه أو الفرع.',
                'Try expanding the date range or adjusting the cafe or branch filter.',
              )}
          </p>
        </div>
      ) : (
        <div
          className="w-full min-w-0"
          style={{ height: ANALYTICS_CHART_HEIGHT }}
          dir="ltr"
        >
          {children}
        </div>
      )}

      {footer && <div className="mt-4">{footer}</div>}
    </section>
  );
}
