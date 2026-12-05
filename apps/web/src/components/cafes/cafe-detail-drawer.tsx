'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Building2, Calendar, Code2, Edit3, Gift, Globe, MapPin } from 'lucide-react';
import {
  Button,
  Drawer,
  ErrorBanner,
  LoadingSkeleton,
  StatusBadge,
} from '@/components/ui/primitives';
import { formatLoyaltyRuleSummary } from '@/lib/cafe-validation';
import { formatTimestamp } from '@/lib/format-utils';
import { useAppPreferences } from '@/providers/app-provider';
import { formatApiError, isAbortError } from '@/services/api';
import { getCafe } from '@/services/dashboard-api';
import type { CafeItem } from '@/types/api';

export interface CafeDetailDrawerProps {
  open: boolean;
  cafeId: string | null;
  tenantId: string | null;
  canEdit: boolean;
  onClose: () => void;
  onEdit: (cafe: CafeItem) => void;
}

export function CafeDetailDrawer({
  open,
  cafeId,
  tenantId,
  canEdit,
  onClose,
  onEdit,
}: CafeDetailDrawerProps) {
  const { locale, t } = useAppPreferences();
  const [cafe, setCafe] = useState<CafeItem | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const tRef = useRef(t);
  tRef.current = t;

  const loadDetail = useCallback(async () => {
    if (!open || !cafeId || !tenantId) {
      abortRef.current?.abort();
      seqRef.current += 1;
      setCafe(null);
      setError(null);
      setLoading(false);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++seqRef.current;

    setLoading(true);
    setError(null);
    setCafe(null);

    try {
      const detail = await getCafe(cafeId, {
        tenantId,
        signal: controller.signal,
      });
      if (seq !== seqRef.current) return;
      setCafe(detail);
    } catch (err) {
      if (isAbortError(err) || seq !== seqRef.current) return;
      setError(formatApiError(err, tRef.current));
    } finally {
      if (seq === seqRef.current) {
        setLoading(false);
      }
    }
  }, [open, cafeId, tenantId]);

  useEffect(() => {
    void loadDetail();
    return () => {
      abortRef.current?.abort();
    };
  }, [loadDetail]);

  const createdLabel = formatTimestamp(cafe?.createdAt, locale);
  const updatedLabel = formatTimestamp(cafe?.updatedAt, locale);
  const loyaltySummary = formatLoyaltyRuleSummary(cafe?.loyaltyRule, locale);

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={t('تفاصيل الكافيه', 'Cafe Details')}
    >
      {loading && <LoadingSkeleton rows={5} />}

      {!loading && error && (
        <ErrorBanner
          message={error}
          onRetry={() => void loadDetail()}
          retryLabel={t('إعادة المحاولة', 'Retry')}
        />
      )}

      {!loading && !error && cafe && (
        <div className="space-y-5" data-testid="cafe-detail-content">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-lg font-bold text-[var(--text-primary)]">
                {cafe.name}
              </h3>
              {cafe.publicCode && (
                <p className="mt-1 inline-flex items-center gap-1.5 font-mono text-xs text-[var(--text-secondary)]">
                  <Code2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{cafe.publicCode}</span>
                </p>
              )}
            </div>
            <StatusBadge status={cafe.status} />
          </div>

          {cafe.description && (
            <div className="rounded-[14px] border border-[var(--border)] bg-[var(--bg)] p-3.5">
              <p className="text-xs font-semibold text-[var(--text-secondary)]">
                {t('الوصف', 'Description')}
              </p>
              <p className="mt-1 text-sm text-[var(--text-primary)]">
                {cafe.description}
              </p>
            </div>
          )}

          {cafe.logoUrl && (
            <div className="rounded-[14px] border border-[var(--border)] bg-[var(--bg)] p-3.5">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)]">
                <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t('رابط الشعار', 'Logo URL')}</span>
              </p>
              <p className="mt-1 break-all font-mono text-xs text-[var(--text-primary)]">
                {cafe.logoUrl}
              </p>
            </div>
          )}

          {loyaltySummary && (
            <div className="rounded-[14px] border border-[var(--border)] bg-[var(--bg)] p-3.5">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)]">
                <Gift className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t('قاعدة الولاء الأساسية', 'Base Loyalty Rule')}</span>
              </p>
              <p className="mt-1 text-sm font-medium text-[var(--text-primary)]">
                {loyaltySummary}
              </p>
            </div>
          )}

          {(createdLabel || updatedLabel) && (
            <div className="rounded-[14px] border border-[var(--border)] bg-[var(--bg)] p-3.5 text-xs">
              <p className="mb-2 flex items-center gap-1.5 font-semibold text-[var(--text-secondary)]">
                <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t('التواريخ', 'Timestamps')}</span>
              </p>
              <dl className="space-y-1">
                {createdLabel && (
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-[var(--text-secondary)]">
                      {t('تاريخ الإنشاء', 'Created')}
                    </dt>
                    <dd className="font-medium text-[var(--text-primary)]">
                      {createdLabel}
                    </dd>
                  </div>
                )}
                {updatedLabel && (
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-[var(--text-secondary)]">
                      {t('آخر تحديث', 'Updated')}
                    </dt>
                    <dd className="font-medium text-[var(--text-primary)]">
                      {updatedLabel}
                    </dd>
                  </div>
                )}
              </dl>
            </div>
          )}

          {Array.isArray(cafe.branches) && (
            <div>
              <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)]">
                <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {t(
                    `الفروع المصرح بها (${cafe.branches.length})`,
                    `Authorized Branches (${cafe.branches.length})`,
                  )}
                </span>
              </p>
              {cafe.branches.length === 0 ? (
                <p className="rounded-[12px] border border-dashed border-[var(--border)] p-3 text-xs text-[var(--text-secondary)]">
                  {t('لا توجد فروع مضافة لهذا الكافيه بعد.', 'No branches added to this cafe yet.')}
                </p>
              ) : (
                <ul className="space-y-2">
                  {cafe.branches.map((branch) => (
                    <li
                      key={branch.id}
                      className="flex items-start justify-between gap-3 rounded-[12px] border border-[var(--border)] bg-[var(--bg)] p-3"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                          {branch.name}
                        </p>
                        {branch.address && (
                          <p className="mt-0.5 flex items-center gap-1 text-xs text-[var(--text-secondary)]">
                            <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span className="truncate">{branch.address}</span>
                          </p>
                        )}
                      </div>
                      <StatusBadge status={branch.status} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {canEdit && (
            <div className="border-t border-[var(--border)] pt-4">
              <Button
                type="button"
                className="w-full"
                onClick={() => {
                  onClose();
                  onEdit(cafe);
                }}
              >
                <Edit3 className="h-4 w-4" aria-hidden="true" />
                <span>{t('تعديل الكافيه', 'Edit Cafe')}</span>
              </Button>
            </div>
          )}
        </div>
      )}
    </Drawer>
  );
}
