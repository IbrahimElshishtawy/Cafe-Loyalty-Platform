'use client';

import React from 'react';
import { Activity, User } from 'lucide-react';
import { StatusBadge } from '@/components/ui/primitives';
import {
  extractAllowedActivityMetadata,
  formatActivityActionLabel,
  formatTimestamp,
} from '@/lib/format-utils';
import { useAppPreferences } from '@/providers/app-provider';
import type { OwnerOverviewRecentActivityItem } from '@/types/dashboard';

export type SafeRecentActivityItem = OwnerOverviewRecentActivityItem & {
  /** Optional metadata if present; strictly filtered through allowlist. */
  metadata?: unknown;
};

export interface OwnerRecentActivityProps {
  items: readonly SafeRecentActivityItem[];
}

export function OwnerRecentActivity({ items }: OwnerRecentActivityProps) {
  const { locale, t } = useAppPreferences();

  return (
    <section
      aria-label={t('أحدث النشاطات', 'Recent Activity')}
      data-testid="owner-recent-activity"
      className="rounded-[20px] border border-[var(--border)] bg-[var(--surface)] p-5"
    >
      <div className="mb-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Activity
            className="h-4 w-4 text-[var(--primary)]"
            aria-hidden="true"
          />
          <h2 className="text-base font-bold text-[var(--text-primary)]">
            {t('أحدث النشاطات', 'Recent Activity')}
          </h2>
        </div>
        <span className="text-xs text-[var(--text-secondary)]">
          {t('نطاق المؤسسة', 'Tenant-wide')}
        </span>
      </div>

      {items.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-[14px] border border-dashed border-[var(--border)] bg-[var(--bg)] px-4 py-10 text-center">
          <p className="text-sm font-medium text-[var(--text-primary)]">
            {t('لا توجد نشاطات مسجلة بعد', 'No recent activity yet')}
          </p>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            {t(
              'ستظهر تحديثات الكافيهات والفروع وسجل العمليات هنا.',
              'Cafe, branch, and operational audit events will appear here.',
            )}
          </p>
        </div>
      ) : (
        <ul className="space-y-3">
          {items.map((item) => {
            const actionLabel = formatActivityActionLabel(item.action, locale);
            const actorName = item.actor?.fullName?.trim() || null;
            const actorRole = item.actorRole?.trim() || null;
            const entityType = item.entityType?.trim() || null;
            const entityId = item.entityId?.trim() || null;
            const timestamp = formatTimestamp(item.createdAt, locale);
            const allowedMeta = extractAllowedActivityMetadata(item.metadata);

            return (
              <li
                key={item.id}
                className="rounded-[14px] border border-[var(--border)] bg-[var(--bg)] px-3.5 py-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-[var(--text-primary)]">
                      {actionLabel}
                    </p>

                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--text-secondary)]">
                      <span className="inline-flex items-center gap-1">
                        <User className="h-3 w-3" aria-hidden="true" />
                        <span>
                          {actorName ?? t('النظام', 'System')}
                          {actorRole ? ` (${actorRole})` : ''}
                        </span>
                      </span>

                      {entityType && (
                        <span>
                          · {entityType}
                          {entityId ? ` #${entityId.slice(0, 8)}` : ''}
                        </span>
                      )}

                      {timestamp && <span>· {timestamp}</span>}
                    </div>

                    {allowedMeta.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {allowedMeta.map((entry) => (
                          <span
                            key={entry.key}
                            className="inline-flex items-center gap-1 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]"
                          >
                            <span className="font-medium text-[var(--text-primary)]">
                              {locale === 'ar' ? entry.labelAr : entry.labelEn}:
                            </span>
                            <span>{entry.value}</span>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {item.status && <StatusBadge status={item.status} />}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
