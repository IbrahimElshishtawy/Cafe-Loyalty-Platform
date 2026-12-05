'use client';

import React, { useMemo } from 'react';
import { Calendar } from 'lucide-react';
import { useAppPreferences } from '@/providers/app-provider';

export type DateRangePeriod = 'daily' | 'weekly' | 'monthly' | 'custom';

export interface DateRangeValue {
  period: DateRangePeriod;
  from: string;
  to: string;
  timezone: string;
}

export const MAX_CUSTOM_DATE_RANGE_DAYS = 366;

export function getBrowserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export interface DateRangeValidationResult {
  valid: boolean;
  errorCode:
    | null
    | 'MISSING_BOUNDS'
    | 'INVALID_FORMAT'
    | 'INVERTED_RANGE'
    | 'RANGE_TOO_LARGE';
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Validates a custom date range against backend Phase 5.1 rules:
 * - Both `from` and `to` required for custom period (YYYY-MM-DD)
 * - `from <= to`
 * - Span <= 366 days
 */
export function validateDateRange(
  value: Pick<DateRangeValue, 'period' | 'from' | 'to'>,
): DateRangeValidationResult {
  if (value.period !== 'custom') {
    return { valid: true, errorCode: null };
  }

  if (!value.from || !value.to) {
    return { valid: false, errorCode: 'MISSING_BOUNDS' };
  }

  if (!ISO_DATE_RE.test(value.from) || !ISO_DATE_RE.test(value.to)) {
    return { valid: false, errorCode: 'INVALID_FORMAT' };
  }

  const fromMs = Date.parse(`${value.from}T00:00:00Z`);
  const toMs = Date.parse(`${value.to}T00:00:00Z`);
  if (Number.isNaN(fromMs) || Number.isNaN(toMs)) {
    return { valid: false, errorCode: 'INVALID_FORMAT' };
  }

  if (fromMs > toMs) {
    return { valid: false, errorCode: 'INVERTED_RANGE' };
  }

  const diffDays = Math.floor((toMs - fromMs) / (1000 * 60 * 60 * 24));
  if (diffDays > MAX_CUSTOM_DATE_RANGE_DAYS) {
    return { valid: false, errorCode: 'RANGE_TOO_LARGE' };
  }

  return { valid: true, errorCode: null };
}

export interface DateRangeFilterProps {
  value: DateRangeValue;
  onChange: (next: DateRangeValue) => void;
  disabled?: boolean;
  className?: string;
}

export function DateRangeFilter({
  value,
  onChange,
  disabled = false,
  className = '',
}: DateRangeFilterProps) {
  const { t } = useAppPreferences();

  const validation = useMemo(() => validateDateRange(value), [value]);

  const errorMessage = useMemo(() => {
    switch (validation.errorCode) {
      case 'MISSING_BOUNDS':
        return t(
          'يرجى تحديد تاريخ البداية وتاريخ النهاية.',
          'Please select both start and end dates.',
        );
      case 'INVALID_FORMAT':
        return t('تنسيق التاريخ غير صالح.', 'Invalid date format.');
      case 'INVERTED_RANGE':
        return t(
          'تاريخ البداية يجب أن يسبق أو يساوي تاريخ النهاية.',
          'Start date must be on or before end date.',
        );
      case 'RANGE_TOO_LARGE':
        return t(
          `الحد الأقصى للنطاق المخصص هو ${MAX_CUSTOM_DATE_RANGE_DAYS} يوماً.`,
          `Custom date range cannot exceed ${MAX_CUSTOM_DATE_RANGE_DAYS} days.`,
        );
      default:
        return null;
    }
  }, [validation.errorCode, t]);

  const presets: Array<{ key: DateRangePeriod; label: string }> = [
    { key: 'daily', label: t('يومي', 'Daily') },
    { key: 'weekly', label: t('أسبوعي', 'Weekly') },
    { key: 'monthly', label: t('شهري', 'Monthly') },
    { key: 'custom', label: t('مخصص', 'Custom') },
  ];

  const handlePeriodChange = (period: DateRangePeriod) => {
    onChange({
      ...value,
      period,
      timezone: value.timezone || getBrowserTimezone(),
    });
  };

  return (
    <div className={`space-y-2 ${className}`}>
      <div className="flex flex-wrap items-center gap-2">
        <div
          role="group"
          aria-label={t('الفترة الزمنية', 'Date Range Period')}
          className="inline-flex rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-1"
        >
          {presets.map((preset) => {
            const active = value.period === preset.key;
            return (
              <button
                key={preset.key}
                type="button"
                disabled={disabled}
                aria-pressed={active}
                onClick={() => handlePeriodChange(preset.key)}
                className={`rounded-[8px] px-3 py-1.5 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-50 ${
                  active
                    ? 'bg-[var(--primary)] text-[var(--primary-fg)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        {value.period === 'custom' && (
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
              <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t('من', 'From')}</span>
              <input
                type="date"
                aria-label={t('من تاريخ', 'From date')}
                disabled={disabled}
                value={value.from}
                onChange={(e) =>
                  onChange({
                    ...value,
                    from: e.target.value,
                    timezone: value.timezone || getBrowserTimezone(),
                  })
                }
                className="h-9 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] disabled:opacity-50"
              />
            </label>

            <label className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
              <span>{t('إلى', 'To')}</span>
              <input
                type="date"
                aria-label={t('إلى تاريخ', 'To date')}
                disabled={disabled}
                value={value.to}
                onChange={(e) =>
                  onChange({
                    ...value,
                    to: e.target.value,
                    timezone: value.timezone || getBrowserTimezone(),
                  })
                }
                className="h-9 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] disabled:opacity-50"
              />
            </label>
          </div>
        )}
      </div>

      {errorMessage && (
        <p
          role="alert"
          className="text-xs font-medium text-[var(--error)]"
        >
          {errorMessage}
        </p>
      )}
    </div>
  );
}
