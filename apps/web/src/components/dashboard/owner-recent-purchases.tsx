'use client';

import React from 'react';
import Link from 'next/link';
import { Receipt } from 'lucide-react';
import { StatusBadge } from '@/components/ui/primitives';
import {
  formatIntegerCount,
  formatMonetaryAmount,
  formatTimestamp,
} from '@/lib/format-utils';
import { useAppPreferences } from '@/providers/app-provider';
import type { OwnerOverviewRecentPurchaseItem } from '@/types/dashboard';

export interface OwnerRecentPurchasesProps {
  items: readonly OwnerOverviewRecentPurchaseItem[];
}

export function OwnerRecentPurchases({ items }: OwnerRecentPurchasesProps) {
  const { locale, t } = useAppPreferences();

  return (
    <section
      aria-label={t('أحدث المشتريات', 'Recent Purchases')}
      data-testid="owner-recent-purchases"
      className="rounded-[20px] border border-[var(--border)] bg-[var(--surface)] p-5"
    >
      <div className="mb-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Receipt
            className="h-4 w-4 text-[var(--primary)]"
            aria-hidden="true"
          />
          <h2 className="text-base font-bold text-[var(--text-primary)]">
            {t('أحدث المشتريات', 'Recent Purchases')}
          </h2>
        </div>
        <Link
          href="/dashboard/purchases"
          className="text-xs font-semibold text-[var(--primary)] hover:underline"
        >
          {t('عرض الكل', 'View all')}
        </Link>
      </div>

      {items.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-[14px] border border-dashed border-[var(--border)] bg-[var(--bg)] px-4 py-10 text-center">
          <p className="text-sm font-medium text-[var(--text-primary)]">
            {t('لا توجد مشتريات مسجلة بعد', 'No purchases recorded yet')}
          </p>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            {t(
              'ستظهر أحدث عمليات الشراء المسجلة عبر الفروع هنا.',
              'Recent purchases recorded across your branches will appear here.',
            )}
          </p>
        </div>
      ) : (
        <ul className="space-y-3">
          {items.map((purchase) => {
            const customerName =
              purchase.customer?.fullName?.trim() || t('عميل', 'Customer');
            const branchName = purchase.branch?.name?.trim() || null;
            const timestamp = formatTimestamp(purchase.createdAt, locale);
            const formattedAmount = formatMonetaryAmount(
              purchase.amount,
              purchase.currency,
            );
            const pointsLabel = t(
              `+${formatIntegerCount(purchase.pointsEarned, locale)} نقطة`,
              `+${formatIntegerCount(purchase.pointsEarned, locale)} pts`,
            );

            return (
              <li
                key={purchase.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[var(--border)] bg-[var(--bg)] px-3.5 py-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                    {customerName}
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                    {branchName ?? t('فرع', 'Branch')}
                    {timestamp ? ` · ${timestamp}` : ''}
                  </p>
                </div>

                <div className="flex flex-col items-end gap-1 text-end">
                  <p
                    className="text-sm font-bold text-[var(--text-primary)]"
                    dir="ltr"
                  >
                    {formattedAmount}
                  </p>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                      {pointsLabel}
                    </span>
                    <StatusBadge status={purchase.status} />
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
