'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Input, Select } from '@/components/ui/form-controls';
import { Button, ConfirmDialog, ErrorBanner, Modal } from '@/components/ui/primitives';
import {
  type CafeFormFieldErrors,
  type EditCafeFormValues,
  formatLoyaltyRuleSummary,
  validateUpdateCafeForm,
} from '@/lib/cafe-validation';
import { useAppPreferences } from '@/providers/app-provider';
import { formatApiError } from '@/services/api';
import { updateCafe } from '@/services/dashboard-api';
import type { CafeItem } from '@/types/api';
import type { CafeStatus, UpdateCafePayload } from '@/types/dashboard';

export interface EditCafeModalProps {
  open: boolean;
  cafe: CafeItem | null;
  tenantId: string | null;
  allowStatusChange: boolean;
  onClose: () => void;
  onUpdated: (cafe: CafeItem) => Promise<void> | void;
}

export function EditCafeModal({
  open,
  cafe,
  tenantId,
  allowStatusChange,
  onClose,
  onUpdated,
}: EditCafeModalProps) {
  const { locale, t } = useAppPreferences();
  const [values, setValues] = useState<EditCafeFormValues>({
    name: '',
    description: '',
    logoUrl: '',
    status: 'ACTIVE',
  });
  const [fieldErrors, setFieldErrors] = useState<CafeFormFieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [pendingPayload, setPendingPayload] = useState<UpdateCafePayload | null>(null);
  const submittingRef = useRef(false);

  useEffect(() => {
    if (open && cafe) {
      setValues({
        name: cafe.name ?? '',
        description: cafe.description ?? '',
        logoUrl: cafe.logoUrl ?? '',
        status: cafe.status,
      });
      setFieldErrors({});
      setSubmitError(null);
      setPendingPayload(null);
      setSubmitting(false);
      submittingRef.current = false;
    }
  }, [open, cafe]);

  const handleClose = () => {
    if (submittingRef.current) return;
    setPendingPayload(null);
    onClose();
  };

  const executeUpdate = async (payload: UpdateCafePayload) => {
    if (!cafe || !tenantId || submittingRef.current) return;

    submittingRef.current = true;
    setSubmitting(true);
    setSubmitError(null);

    try {
      const updated = await updateCafe(cafe.id, payload, { tenantId });
      setPendingPayload(null);
      await onUpdated(updated);
      onClose();
    } catch (err) {
      setPendingPayload(null);
      setSubmitError(formatApiError(err, t));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cafe || !tenantId || submittingRef.current) return;

    const { payload, errors } = validateUpdateCafeForm(
      values,
      { allowStatus: allowStatusChange },
      t,
    );
    if (!payload) {
      setFieldErrors(errors);
      return;
    }

    setFieldErrors({});

    if (
      allowStatusChange &&
      payload.status !== undefined &&
      payload.status !== cafe.status
    ) {
      setPendingPayload(payload);
      return;
    }

    await executeUpdate(payload);
  };

  const loyaltySummary = formatLoyaltyRuleSummary(cafe?.loyaltyRule, locale);

  const statusOptions: Array<{ value: CafeStatus; label: string }> = [
    { value: 'ACTIVE', label: t('نشط (ACTIVE)', 'Active (ACTIVE)') },
    { value: 'INACTIVE', label: t('غير نشط (INACTIVE)', 'Inactive (INACTIVE)') },
    { value: 'SUSPENDED', label: t('موقوف (SUSPENDED)', 'Suspended (SUSPENDED)') },
  ];

  return (
    <>
      <Modal
        open={open && Boolean(cafe)}
        onClose={handleClose}
        title={t('تعديل بيانات الكافيه', 'Edit Cafe')}
      >
        <form
          onSubmit={handleSubmit}
          noValidate
          className="space-y-4"
          data-testid="edit-cafe-form"
        >
          {submitError && <ErrorBanner message={submitError} />}

          <Input
            label={t('اسم الكافيه *', 'Cafe Name *')}
            name="name"
            value={values.name}
            onChange={(e) => {
              setValues((prev) => ({ ...prev, name: e.target.value }));
              if (fieldErrors.name) {
                setFieldErrors((prev) => ({ ...prev, name: undefined }));
              }
              if (submitError) setSubmitError(null);
            }}
            error={fieldErrors.name}
            disabled={submitting}
            required
          />

          <div>
            <label
              htmlFor="edit-cafe-description"
              className="mb-1.5 block text-xs font-semibold text-[var(--text-primary)]"
            >
              {t('الوصف', 'Description')}
            </label>
            <textarea
              id="edit-cafe-description"
              name="description"
              rows={3}
              value={values.description}
              onChange={(e) => {
                setValues((prev) => ({ ...prev, description: e.target.value }));
                if (submitError) setSubmitError(null);
              }}
              disabled={submitting}
              className="w-full rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/70 transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-55"
            />
          </div>

          <Input
            label={t('رابط الشعار (اختياري)', 'Logo URL (Optional)')}
            name="logoUrl"
            type="url"
            value={values.logoUrl}
            onChange={(e) => {
              setValues((prev) => ({ ...prev, logoUrl: e.target.value }));
              if (fieldErrors.logoUrl) {
                setFieldErrors((prev) => ({ ...prev, logoUrl: undefined }));
              }
              if (submitError) setSubmitError(null);
            }}
            placeholder="https://cdn.example.com/logo.png"
            error={fieldErrors.logoUrl}
            disabled={submitting}
          />

          {allowStatusChange && (
            <Select
              label={t('حالة الكافيه', 'Cafe Status')}
              name="status"
              value={values.status}
              options={statusOptions}
              onChange={(e) => {
                setValues((prev) => ({
                  ...prev,
                  status: e.target.value as CafeStatus,
                }));
                if (fieldErrors.status) {
                  setFieldErrors((prev) => ({ ...prev, status: undefined }));
                }
                if (submitError) setSubmitError(null);
              }}
              error={fieldErrors.status}
              hint={t(
                'تغيير الحالة إلى غير نشط أو موقوف يوقف العمليات التشغيلية لفروع هذا الكافيه.',
                'Setting status to INACTIVE or SUSPENDED blocks operational branch actions for this cafe.',
              )}
              disabled={submitting}
            />
          )}

          {loyaltySummary && (
            <div className="rounded-[12px] border border-[var(--border)] bg-[var(--surface-muted)]/60 px-3.5 py-2.5">
              <p className="text-[11px] font-semibold text-[var(--text-secondary)]">
                {t('قاعدة الولاء الأساسية (للقراءة فقط)', 'Base Loyalty Rule (Read-only)')}
              </p>
              <p className="mt-1 text-xs font-medium text-[var(--text-primary)]">
                {loyaltySummary}
              </p>
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={handleClose}
              disabled={submitting}
            >
              {t('إلغاء', 'Cancel')}
            </Button>
            <Button type="submit" loading={submitting} disabled={submitting}>
              {t('حفظ التغييرات', 'Save Changes')}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(pendingPayload)}
        onClose={() => {
          if (!submittingRef.current) setPendingPayload(null);
        }}
        onConfirm={() => {
          if (pendingPayload) {
            void executeUpdate(pendingPayload);
          }
        }}
        title={t('تأكيد تغيير حالة الكافيه', 'Confirm Cafe Status Change')}
        description={
          pendingPayload?.status && cafe
            ? t(
                `هل أنت متأكد من تغيير حالة "${cafe.name}" من ${cafe.status} إلى ${pendingPayload.status}؟ قد يؤدي ذلك إلى إيقاف العمليات المرتبطة بهذا الكافيه وتحديث السياق النشط.`,
                `Are you sure you want to change "${cafe.name}" status from ${cafe.status} to ${pendingPayload.status}? This may halt branch operations for this cafe and reset active branch selections.`,
              )
            : ''
        }
        confirmLabel={t('تأكيد التغيير', 'Confirm Change')}
        cancelLabel={t('تراجع', 'Cancel')}
        loading={submitting}
        danger={pendingPayload?.status !== 'ACTIVE'}
      />
    </>
  );
}
