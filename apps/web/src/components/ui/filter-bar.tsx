'use client';

import React from 'react';
import { RotateCcw, Search } from 'lucide-react';
import { Button } from '@/components/ui/primitives';
import { useAppPreferences } from '@/providers/app-provider';

export interface FilterBarProps {
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  searchPlaceholder?: string;
  onReset?: () => void;
  hasActiveFilters?: boolean;
  disabled?: boolean;
  children?: React.ReactNode;
  className?: string;
}

export function FilterBar({
  searchValue,
  onSearchChange,
  searchPlaceholder,
  onReset,
  hasActiveFilters = false,
  disabled = false,
  children,
  className = '',
}: FilterBarProps) {
  const { t } = useAppPreferences();

  return (
    <div
      className={`mb-5 flex flex-wrap items-center gap-3 rounded-[18px] border border-[var(--border)] bg-[var(--surface)] p-3.5 ${className}`}
    >
      {onSearchChange && (
        <div className="relative min-w-[200px] flex-1">
          <Search
            className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]"
            aria-hidden="true"
          />
          <input
            type="search"
            disabled={disabled}
            value={searchValue ?? ''}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder ?? t('بحث...', 'Search...')}
            aria-label={searchPlaceholder ?? t('بحث', 'Search')}
            className="h-10 w-full rounded-[12px] border border-[var(--border)] bg-[var(--bg)] ps-9 pe-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/70 focus:outline-none focus:ring-2 focus:ring-[var(--accent)] disabled:opacity-55"
          />
        </div>
      )}

      {children && (
        <div className="flex flex-wrap items-center gap-2.5">{children}</div>
      )}

      {onReset && hasActiveFilters && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={disabled}
          onClick={onReset}
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t('مسح الفلاتر', 'Clear filters')}</span>
        </Button>
      )}
    </div>
  );
}
