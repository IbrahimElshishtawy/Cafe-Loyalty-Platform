'use client';

import React, { useMemo } from 'react';
import { Building2, CalendarRange, Globe, RefreshCw, Store } from 'lucide-react';
import {
  DateRangeFilter,
  type DateRangeValue,
} from '@/components/ui/date-range-filter';
import { FilterBar } from '@/components/ui/filter-bar';
import { Select } from '@/components/ui/form-controls';
import { Button } from '@/components/ui/primitives';
import { useAppPreferences } from '@/providers/app-provider';
import type { CafeItem } from '@/types/api';
import type { ResolvedAnalyticsRangeDto } from '@/types/dashboard';

export interface VerifiedBranchOption {
  branchId: string;
  branchName: string;
  cafeId: string;
  cafeName: string;
}

const COMMON_TIMEZONES = [
  'UTC',
  'Africa/Cairo',
  'Asia/Riyadh',
  'Asia/Dubai',
  'Asia/Kuwait',
  'Asia/Amman',
  'Europe/London',
  'Europe/Berlin',
  'America/New_York',
  'America/Los_Angeles',
] as const;

export interface OwnerAnalyticsFiltersProps {
  dateRange: DateRangeValue;
  onDateRangeChange: (next: DateRangeValue) => void;
  cafes: readonly CafeItem[];
  selectedCafeId: string | null;
  onSelectCafe: (cafeId: string | null) => void;
  branches: readonly VerifiedBranchOption[];
  selectedBranchId: string | null;
  onSelectBranch: (branchId: string | null) => void;
  resolvedRange: ResolvedAnalyticsRangeDto | null | undefined;
  hasActiveFilters: boolean;
  onClearFilters: () => void;
  onRefresh: () => void;
  loading?: boolean;
  disabled?: boolean;
}

export function OwnerAnalyticsFilters({
  dateRange,
  onDateRangeChange,
  cafes,
  selectedCafeId,
  onSelectCafe,
  branches,
  selectedBranchId,
  onSelectBranch,
  resolvedRange,
  hasActiveFilters,
  onClearFilters,
  onRefresh,
  loading = false,
  disabled = false,
}: OwnerAnalyticsFiltersProps) {
  const { t } = useAppPreferences();

  const timezoneOptions = useMemo(() => {
    const list = new Set<string>(COMMON_TIMEZONES);
    if (dateRange.timezone) {
      list.add(dateRange.timezone);
    }
    return Array.from(list);
  }, [dateRange.timezone]);

  const showBranchSelector = branches.length > 0 || selectedBranchId !== null;

  const granularityLabel = useMemo(() => {
    if (!resolvedRange?.granularity) return null;
    switch (resolvedRange.granularity) {
      case 'day':
        return t('يومي', 'Daily');
      case 'week':
        return t('أسبوعي', 'Weekly');
      case 'month':
        return t('شهري', 'Monthly');
      default:
        return resolvedRange.granularity;
    }
  }, [resolvedRange?.granularity, t]);

  const selectedCafeName = selectedCafeId
    ? cafes.find((c) => c.id === selectedCafeId)?.name ??
      t('نطاق كافيه غير صالح', 'Invalid cafe scope')
    : t('جميع الكافيهات', 'All Cafes');

  return (
    <FilterBar
      hasActiveFilters={hasActiveFilters}
      onReset={onClearFilters}
      disabled={disabled}
      className="flex-col items-stretch gap-3.5"
    >
      <div className="flex w-full flex-wrap items-start justify-between gap-3">
        <DateRangeFilter
          value={dateRange}
          onChange={onDateRangeChange}
          disabled={disabled}
        />

        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={disabled || loading}
          onClick={onRefresh}
          aria-label={t('تحديث التحليلات', 'Refresh analytics')}
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>{t('تحديث', 'Refresh')}</span>
        </Button>
      </div>

      <div className="flex w-full flex-wrap items-center gap-3">
        <div className="min-w-[200px] flex-1 sm:max-w-[240px]">
          <Select
            id="owner-analytics-cafe-filter"
            aria-label={t('تصفية حسب الكافيه', 'Filter by cafe')}
            value={selectedCafeId ?? ''}
            disabled={disabled || loading}
            onChange={(e) => {
              const raw = e.target.value;
              onSelectCafe(raw === '' ? null : raw);
            }}
            className="h-10"
          >
            <option value="">{t('جميع الكافيهات', 'All Cafes')}</option>
            {cafes.map((cafe) => (
              <option key={cafe.id} value={cafe.id}>
                {cafe.name}
              </option>
            ))}
          </Select>
        </div>

        {showBranchSelector && (
          <div className="min-w-[200px] flex-1 sm:max-w-[260px]">
            <Select
              id="owner-analytics-branch-filter"
              aria-label={t('تصفية حسب الفرع', 'Filter by branch')}
              value={selectedBranchId ?? ''}
              disabled={disabled || loading}
              onChange={(e) => {
                const raw = e.target.value;
                onSelectBranch(raw === '' ? null : raw);
              }}
              className="h-10"
            >
              <option value="">{t('جميع الفروع', 'All Branches')}</option>
              {branches.map((branch) => (
                <option key={branch.branchId} value={branch.branchId}>
                  {selectedCafeId
                    ? branch.branchName
                    : `${branch.branchName} — ${branch.cafeName}`}
                </option>
              ))}
            </Select>
          </div>
        )}

        <div className="min-w-[180px] flex-1 sm:max-w-[220px]">
          <Select
            id="owner-analytics-timezone-filter"
            aria-label={t('المنطقة الزمنية', 'Timezone')}
            value={dateRange.timezone}
            disabled={disabled || loading}
            onChange={(e) =>
              onDateRangeChange({
                ...dateRange,
                timezone: e.target.value,
              })
            }
            className="h-10"
          >
            {timezoneOptions.map((tz) => (
              <option key={tz} value={tz}>
                {tz}
              </option>
            ))}
          </Select>
        </div>
      </div>

      <div className="flex w-full flex-wrap items-center gap-2 text-xs">
        <span
          data-testid="analytics-scope-badge"
          className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--bg)] px-3 py-1 font-medium text-[var(--text-primary)]"
        >
          <Building2
            className="h-3.5 w-3.5 text-[var(--primary)]"
            aria-hidden="true"
          />
          <span>{selectedCafeName}</span>
        </span>

        {selectedBranchId && (
          <span
            data-testid="analytics-branch-badge"
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--bg)] px-3 py-1 font-medium text-[var(--text-primary)]"
          >
            <Store
              className="h-3.5 w-3.5 text-[var(--accent)]"
              aria-hidden="true"
            />
            <span>
              {branches.find((b) => b.branchId === selectedBranchId)
                ?.branchName ?? t('فرع محدد', 'Selected Branch')}
            </span>
          </span>
        )}

        {resolvedRange?.fromDate && resolvedRange?.toDate && (
          <span
            data-testid="analytics-resolved-range"
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface-muted)]/60 px-3 py-1 text-[var(--text-secondary)]"
          >
            <CalendarRange className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {resolvedRange.fromDate} → {resolvedRange.toDate}
            </span>
            {granularityLabel && <span>({granularityLabel})</span>}
          </span>
        )}

        <span
          data-testid="analytics-timezone-badge"
          className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface-muted)]/60 px-3 py-1 text-[var(--text-secondary)]"
        >
          <Globe className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{resolvedRange?.timezone ?? dateRange.timezone}</span>
        </span>
      </div>
    </FilterBar>
  );
}
