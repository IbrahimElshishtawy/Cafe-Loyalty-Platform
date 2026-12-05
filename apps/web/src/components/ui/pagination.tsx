'use client';

import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/primitives';
import { useAppPreferences } from '@/providers/app-provider';

export interface PaginationControlsProps {
  page: number;
  totalPages: number;
  total: number;
  limit?: number;
  loading?: boolean;
  onPageChange: (nextPage: number) => void;
  className?: string;
}

export function PaginationControls({
  page,
  totalPages,
  total,
  loading = false,
  onPageChange,
  className = '',
}: PaginationControlsProps) {
  const { dir, t } = useAppPreferences();
  const safeTotalPages = Math.max(1, totalPages);
  const canPrev = page > 1 && !loading;
  const canNext = page < safeTotalPages && !loading;

  const PrevIcon = dir === 'rtl' ? ChevronRight : ChevronLeft;
  const NextIcon = dir === 'rtl' ? ChevronLeft : ChevronRight;

  return (
    <nav
      aria-label={t('التنقل بين الصفحات', 'Pagination')}
      className={`flex flex-wrap items-center justify-between gap-3 pt-4 ${className}`}
    >
      <p className="text-xs text-[var(--text-secondary)]">
        {t(
          `صفحة ${page} من ${safeTotalPages} · الإجمالي: ${total}`,
          `Page ${page} of ${safeTotalPages} · Total: ${total}`,
        )}
      </p>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={!canPrev}
          onClick={() => onPageChange(page - 1)}
          aria-label={t('الصفحة السابقة', 'Previous page')}
        >
          <PrevIcon className="h-4 w-4" aria-hidden="true" />
          <span>{t('السابق', 'Previous')}</span>
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={!canNext}
          onClick={() => onPageChange(page + 1)}
          aria-label={t('الصفحة التالية', 'Next page')}
        >
          <span>{t('التالي', 'Next')}</span>
          <NextIcon className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>
    </nav>
  );
}
