'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Input } from '@/components/ui/form-controls';
import { Button, ErrorBanner, Modal } from '@/components/ui/primitives';
import {
  type CafeFormFieldErrors,
  type CreateCafeFormValues,
  normalizeCurrencyInput,
  validateCreateCafeForm,
} from '@/lib/cafe-validation';
import { useAppPreferences } from '@/providers/app-provider';
import { formatApiError } from '@/services/api';
import { createCafe } from '@/services/dashboard-api';
import type { CafeItem } from '@/types/api';

const EMPTY_FORM: CreateCafeFormValues = {
  name: '',
  description: '',
  logoUrl: '',
  amountPerPoint: '',
  minRedeemPoints: '',
  currency: '',
};

export interface CreateCafeModalProps {
  open: boolean;
  tenantId: string | null;
  onClose: () => void;
  onCreated: (cafe: CafeItem) => Promise<void> | void;
}

export function CreateCafeModal({
  open,
  tenantId,
  onClose,
  onCreated,
}: CreateCafeModalProps) {
  const { t } = useAppPreferences();
  const [values, setValues] = useState<CreateCafeFormValues>(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState<CafeFormFieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);

  useEffect(() => {
    if (open) {
      setValues(EMPTY_FORM);
      setFieldErrors({});
      setSubmitError(null);
      setSubmitting(false);
      submittingRef.current = false;
    }
  }, [open]);

  const handleClose = () => {
    if (submittingRef.current) return;
    onClose();
  };

  const handleChange =
    (field: keyof CreateCafeFormValues) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const nextVal = e.target.value;
      setValues((prev) => ({ ...prev, [field]: nextVal }));
      if (fieldErrors[field]) {
        setFieldErrors((prev) => ({ ...prev, [field]: undefined }));
      }
      if (submitError) setSubmitError(null);
    };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || !tenantId) return;

    const { payload, errors } = validateCreateCafeForm(values, t);
    if (!payload) {
      setFieldErrors(errors);
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setFieldErrors({});
    setSubmitError(null);

    try {
      const created = await createCafe(payload, { tenantId });
      await onCreated(created);
      onClose();
    } catch (err) {
      setSubmitError(formatApiError(err, t));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={t('إنشاء كافيه جديد', 'Create New Cafe')}
    >
      <form
        onSubmit={handleSubmit}
        noValidate
        className="space-y-4"
        data-testid="create-cafe-form"
      >
        {submitError && <ErrorBanner message={submitError} />}

        <Input
          label={t('اسم الكافيه *', 'Cafe Name *')}
          name="name"
          value={values.name}
          onChange={handleChange('name')}
          placeholder={t('مثال: محمصة ومقهى البن المختص', 'e.g. Roast & Brew Specialty Coffee')}
          error={fieldErrors.name}
          disabled={submitting}
          required
        />

        <div>
          <label
            htmlFor="create-cafe-description"
            className="mb-1.5 block text-xs font-semibold text-[var(--text-primary)]"
          >
            {t('الوصف (اختياري)', 'Description (Optional)')}
          </label>
          <textarea
            id="create-cafe-description"
            name="description"
            rows={3}
            value={values.description}
            onChange={handleChange('description')}
            placeholder={t('وصف مختصر للكافيه...', 'Brief description of the cafe...')}
            disabled={submitting}
            className="w-full rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/70 transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-55"
          />
        </div>

        <Input
          label={t('رابط الشعار (اختياري)', 'Logo URL (Optional)')}
          name="logoUrl"
          type="url"
          value={values.logoUrl}
          onChange={handleChange('logoUrl')}
          placeholder="https://cdn.example.com/logo.png"
          error={fieldErrors.logoUrl}
          disabled={submitting}
        />

        <div className="rounded-[16px] border border-[var(--border)] bg-[var(--bg)]/60 p-4">
          <p className="text-xs font-semibold text-[var(--text-primary)]">
            {t('قواعد الولاء الأساسية (اختياري)', 'Initial Loyalty Rule (Optional)')}
          </p>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            {t(
              'اترك الحقول فارغة لاستخدام القيم الافتراضية المعتمدة من الخادم.',
              'Leave blank to let the server apply its standard defaults.',
            )}
          </p>

          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Input
              label={t('المبلغ لكل نقطة', 'Amount / Point')}
              name="amountPerPoint"
              inputMode="decimal"
              value={values.amountPerPoint}
              onChange={handleChange('amountPerPoint')}
              placeholder={t('مثال: 10.00', 'e.g. 10.00')}
              error={fieldErrors.amountPerPoint}
              disabled={submitting}
            />

            <Input
              label={t('الحد الأدنى للاستبدال', 'Min Redeem Points')}
              name="minRedeemPoints"
              inputMode="numeric"
              value={values.minRedeemPoints}
              onChange={handleChange('minRedeemPoints')}
              placeholder={t('مثال: 50', 'e.g. 50')}
              error={fieldErrors.minRedeemPoints}
              disabled={submitting}
            />

            <Input
              label={t('العملة (ISO)', 'Currency (ISO)')}
              name="currency"
              maxLength={3}
              value={values.currency}
              onChange={handleChange('currency')}
              onBlur={() => {
                if (values.currency.trim()) {
                  setValues((prev) => ({
                    ...prev,
                    currency: normalizeCurrencyInput(prev.currency),
                  }));
                }
              }}
              placeholder="EGP"
              error={fieldErrors.currency}
              disabled={submitting}
            />
          </div>
        </div>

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
            {t('إنشاء الكافيه', 'Create Cafe')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
