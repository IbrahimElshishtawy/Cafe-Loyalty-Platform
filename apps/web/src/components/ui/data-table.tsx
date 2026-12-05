'use client';

import React from 'react';
import { EmptyState, ErrorBanner, LoadingSkeleton } from '@/components/ui/primitives';
import { useAppPreferences } from '@/providers/app-provider';

export interface DataTableColumn<T> {
  key: string;
  header: string;
  render: (row: T) => React.ReactNode;
  align?: 'start' | 'center' | 'end';
  className?: string;
  /** Hide column in mobile card view when true. */
  hideOnMobile?: boolean;
}

export interface DataTableProps<T> {
  columns: readonly DataTableColumn<T>[];
  data: readonly T[];
  rowKey: (row: T, index: number) => string;
  loading?: boolean;
  skeletonRows?: number;
  error?: string | null;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: React.ReactNode;
  onRowClick?: (row: T) => void;
  className?: string;
}

const ALIGN_CLASS: Record<'start' | 'center' | 'end', string> = {
  start: 'text-start',
  center: 'text-center',
  end: 'text-end',
};

export function DataTable<T>({
  columns,
  data,
  rowKey,
  loading = false,
  skeletonRows = 5,
  error = null,
  onRetry,
  emptyTitle,
  emptyDescription,
  emptyAction,
  onRowClick,
  className = '',
}: DataTableProps<T>) {
  const { t } = useAppPreferences();

  if (error) {
    return (
      <ErrorBanner
        message={error}
        onRetry={onRetry}
        retryLabel={t('إعادة المحاولة', 'Retry')}
      />
    );
  }

  if (loading) {
    return <LoadingSkeleton rows={skeletonRows} />;
  }

  if (data.length === 0) {
    return (
      <EmptyState
        title={emptyTitle ?? t('لا توجد بيانات', 'No data found')}
        description={
          emptyDescription ??
          t(
            'لا توجد سجلات مطابقة لمعايير البحث الحالية.',
            'There are no records matching the current filters.',
          )
        }
        action={emptyAction}
      />
    );
  }

  return (
    <div className={className}>
      {/* Desktop / Tablet Table */}
      <div className="hidden overflow-x-auto rounded-[20px] border border-[var(--border)] bg-[var(--surface)] md:block">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-[var(--border)] bg-[var(--surface-muted)]/60">
              {columns.map((col) => (
                <th
                  key={col.key}
                  scope="col"
                  className={`px-4 py-3 text-xs font-semibold text-[var(--text-secondary)] ${
                    ALIGN_CLASS[col.align ?? 'start']
                  } ${col.className ?? ''}`}
                >
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {data.map((row, index) => {
              const clickable = Boolean(onRowClick);
              return (
                <tr
                  key={rowKey(row, index)}
                  onClick={clickable ? () => onRowClick?.(row) : undefined}
                  onKeyDown={
                    clickable
                      ? (e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onRowClick?.(row);
                          }
                        }
                      : undefined
                  }
                  tabIndex={clickable ? 0 : undefined}
                  className={
                    clickable
                      ? 'cursor-pointer transition-colors hover:bg-[var(--surface-muted)]/60 focus:bg-[var(--surface-muted)] focus:outline-none'
                      : 'transition-colors hover:bg-[var(--surface-muted)]/30'
                  }
                >
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={`px-4 py-3.5 text-[var(--text-primary)] ${
                        ALIGN_CLASS[col.align ?? 'start']
                      } ${col.className ?? ''}`}
                    >
                      {col.render(row)}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile Card List */}
      <div className="space-y-3 md:hidden">
        {data.map((row, index) => {
          const clickable = Boolean(onRowClick);
          return (
            <div
              key={rowKey(row, index)}
              onClick={clickable ? () => onRowClick?.(row) : undefined}
              onKeyDown={
                clickable
                  ? (e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onRowClick?.(row);
                      }
                    }
                  : undefined
              }
              tabIndex={clickable ? 0 : undefined}
              role={clickable ? 'button' : undefined}
              className={`rounded-[16px] border border-[var(--border)] bg-[var(--surface)] p-4 ${
                clickable
                  ? 'cursor-pointer transition-colors hover:bg-[var(--surface-muted)]/50 focus:outline-none focus:ring-2 focus:ring-[var(--accent)]'
                  : ''
              }`}
            >
              <dl className="space-y-2">
                {columns
                  .filter((col) => !col.hideOnMobile)
                  .map((col) => (
                    <div
                      key={col.key}
                      className="flex items-start justify-between gap-3 text-xs"
                    >
                      <dt className="shrink-0 font-semibold text-[var(--text-secondary)]">
                        {col.header}
                      </dt>
                      <dd className="text-end text-[var(--text-primary)]">
                        {col.render(row)}
                      </dd>
                    </div>
                  ))}
              </dl>
            </div>
          );
        })}
      </div>
    </div>
  );
}
