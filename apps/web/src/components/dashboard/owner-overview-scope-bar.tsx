'use client';

import React from 'react';
import { Building2, Clock, RefreshCw } from 'lucide-react';
import { FilterBar } from '@/components/ui/filter-bar';
import { Select } from '@/components/ui/form-controls';
import { Button } from '@/components/ui/primitives';
import { useAppPreferences } from '@/providers/app-provider';
import type { CafeItem } from '@/types/api';

export interface OwnerOverviewScopeBarProps {
  cafes: readonly CafeItem[];
  selectedCafeId: string | null;
  onSelectCafe: (cafeId: string | null) => void;
  onRefresh: () => void;
  loading?: boolean;
  disabled?: boolean;
}

export function OwnerOverviewScopeBar({
  cafes,
  selectedCafeId,
  onSelectCafe,
  onRefresh,
  loading = false,
  disabled = false,
}: OwnerOverviewScopeBarProps) {
  const { t } = useAppPreferences();

  const selectedCafe = selectedCafeId
    ? cafes.find((c) => c.id === selectedCafeId) ?? null
    : null;

  const activeScopeLabel = selectedCafe
    ? selectedCafe.name
    : selectedCafeId
      ? t('نطاق كافيه غير صالح', 'Invalid cafe scope')
      : t('جميع الكافيهات', 'All Cafes');

  return (
    <FilterBar
      hasActiveFilters={selectedCafeId !== null}
      onReset={() => onSelectCafe(null)}
      disabled={disabled}
      className="justify-between"
    >
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-[220px]">
          <Select
            id="owner-overview-cafe-scope"
            aria-label={t('نطاق الكافيه', 'Cafe scope')}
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

        <div
          data-testid="active-scope-indicator"
          className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)]"
        >
          <Building2
            className="h-3.5 w-3.5 text-[var(--primary)]"
            aria-hidden="true"
          />
          <span className="text-[var(--text-secondary)]">
            {t('النطاق الحالي:', 'Current scope:')}
          </span>
          <span className="font-semibold">{activeScopeLabel}</span>
        </div>

        <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface-muted)]/60 px-3 py-1.5 text-xs text-[var(--text-secondary)]">
          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t('إجمالي كل الأوقات', 'All-time overview')}</span>
        </div>
      </div>

      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={disabled || loading}
        onClick={onRefresh}
        aria-label={t('تحديث البيانات', 'Refresh overview')}
      >
        <RefreshCw
          className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
          aria-hidden="true"
        />
        <span>{t('تحديث', 'Refresh')}</span>
      </Button>
    </FilterBar>
  );
}
