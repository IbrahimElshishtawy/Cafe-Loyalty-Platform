'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Plus, Receipt, RotateCcw } from 'lucide-react';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
  LoadingSkeleton,
  Modal,
  PageHeader,
  StatusBadge,
} from '@/components/ui/primitives';
import { useAppPreferences } from '@/providers/app-provider';
import { useAuth } from '@/providers/auth-provider';
import { apiRequest, formatApiError, isAbortError } from '@/services/api';
import {
  BranchItem,
  PaginatedResponse,
  PurchaseItem,
} from '@/types/api';

export default function PurchasesPage() {
  const { t } = useAppPreferences();
  const { activeCafe, activeTenant } = useAuth();

  const [purchases, setPurchases] = useState<PurchaseItem[]>([]);
  const [branches, setBranches] = useState<BranchItem[]>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);

  const [posOpen, setPosOpen] = useState(false);
  const [branchId, setBranchId] = useState('');
  const [customerInput, setCustomerInput] = useState('');
  const [grossAmount, setGrossAmount] = useState('');
  const [discountAmount, setDiscountAmount] = useState('0.00');
  const [posError, setPosError] = useState<string | null>(null);
  const [posSuccess, setPosSuccess] = useState<string | null>(null);
  const [posSubmitting, setPosSubmitting] = useState(false);

  const [refundTarget, setRefundTarget] = useState<PurchaseItem | null>(null);
  const [refundLoading, setRefundLoading] = useState(false);
  const requestSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const canRefund =
    activeTenant?.role === 'OWNER' || activeTenant?.role === 'MANAGER';

  const loadData = useCallback(async () => {
    if (!activeCafe) {
      setPurchases([]);
      setBranches([]);
      setBranchId('');
      setPageError(null);
      setLoading(false);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++requestSeqRef.current;

    setLoading(true);
    setPageError(null);
    setPurchases([]);
    setBranches([]);

    try {
      const params = new URLSearchParams({ limit: '30' });
      if (statusFilter) params.set('status', statusFilter);

      const [pRes, bRes] = await Promise.all([
        apiRequest<PaginatedResponse<PurchaseItem>>(
          `/purchases/cafe/${activeCafe.id}?${params.toString()}`,
          { signal: controller.signal },
        ),
        apiRequest<PaginatedResponse<BranchItem>>(
          `/cafes/${activeCafe.id}/branches?limit=50`,
          { signal: controller.signal },
        ),
      ]);

      if (seq !== requestSeqRef.current) return;

      setPurchases(pRes.data);
      setBranches(bRes.data);
      setBranchId((prev) => {
        if (prev && bRes.data.some((b) => b.id === prev)) return prev;
        if (
          activeTenant?.branchId &&
          bRes.data.some((b) => b.id === activeTenant.branchId)
        ) {
          return activeTenant.branchId;
        }
        return bRes.data[0]?.id ?? '';
      });
    } catch (err) {
      if (isAbortError(err) || seq !== requestSeqRef.current) return;
      setPurchases([]);
      setBranches([]);
      setBranchId('');
      setPageError(formatApiError(err, t));
    } finally {
      if (seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, [activeCafe, statusFilter, activeTenant?.branchId, t]);

  useEffect(() => {
    setPosOpen(false);
    setRefundTarget(null);
  }, [activeCafe?.id]);

  useEffect(() => {
    loadData();
    return () => {
      abortRef.current?.abort();
    };
  }, [loadData]);

  const handleCreatePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    setPosError(null);
    setPosSuccess(null);
    setPosSubmitting(true);

    try {
      if (!branchId || !branches.some((b) => b.id === branchId)) {
        throw new Error(
          t('يرجى اختيار فرع صالح قبل تسجيل الشراء', 'Please select a valid branch before recording a purchase'),
        );
      }
      const trimmed = customerInput.trim();
      const isQr = trimmed.startsWith('cu_');
      const idempotencyKey = `web-pos-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

      const res = await apiRequest<{
        purchase: PurchaseItem;
        loyaltyOutcome: { pointsEarned: number; visitsEarned: number } | null;
      }>('/purchases', {
        method: 'POST',
        body: {
          branchId,
          ...(isQr ? { customerQrCode: trimmed } : { customerId: trimmed }),
          grossAmount,
          discountAmount: discountAmount || '0.00',
          currency: 'EGP',
          idempotencyKey,
        },
      });

      setPosSuccess(
        t(
          `تم تسجيل الشراء بنجاح (+${res.loyaltyOutcome?.pointsEarned ?? 0} نقطة)`,
          `Purchase recorded (+${res.loyaltyOutcome?.pointsEarned ?? 0} pts)`,
        ),
      );
      setGrossAmount('');
      setDiscountAmount('0.00');
      setCustomerInput('');
      await loadData();
    } catch (err) {
      setPosError(formatApiError(err, t));
    } finally {
      setPosSubmitting(false);
    }
  };

  const handleConfirmRefund = async () => {
    if (!refundTarget) return;
    setRefundLoading(true);
    setPageError(null);
    try {
      await apiRequest(`/purchases/${refundTarget.id}/refund`, {
        method: 'POST',
        body: {
          reason: 'Refunded from Cafe Web Dashboard',
          idempotencyKey: `web-refund-${refundTarget.id}`,
        },
      });
      setRefundTarget(null);
      await loadData();
    } catch (err) {
      setRefundTarget(null);
      setPageError(formatApiError(err, t));
    } finally {
      setRefundLoading(false);
    }
  };

  return (
    <div>
      <PageHeader
        title={t('المشتريات والكاشير (POS)', 'Purchases & Cashier POS')}
        subtitle={t(
          'تسجيل المشتريات وحساب النقاط تلقائياً في الخادم مع دعم الإلغاء الآمن',
          'Record customer purchases with backend-calculated loyalty and safe refunds',
        )}
        action={
          <Button onClick={() => setPosOpen(true)}>
            <Plus className="h-4 w-4" />
            <span>{t('تسجيل عملية شراء', 'Record Purchase')}</span>
          </Button>
        }
      />

      <div className="mb-5 flex items-center gap-3">
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-11 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] px-3.5 text-sm"
        >
          <option value="">{t('كل الحالات', 'All Statuses')}</option>
          <option value="COMPLETED">COMPLETED</option>
          <option value="REFUNDED">REFUNDED</option>
        </select>
      </div>

      {pageError && (
        <ErrorBanner
          message={pageError}
          onRetry={loadData}
          retryLabel={t('إعادة المحاولة', 'Retry')}
        />
      )}

      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : purchases.length === 0 ? (
        <EmptyState
          icon={<Receipt className="h-6 w-6" />}
          title={t('لا توجد مشتريات بعد', 'No purchases yet')}
          description={t(
            'سجّل أول عملية شراء لعميل من زر "تسجيل عملية شراء" بالأعلى.',
            'Record your first customer purchase using the button above.',
          )}
        />
      ) : (
        <div className="overflow-x-auto rounded-[20px] border border-[var(--border)] bg-[var(--surface)]">
          <table className="w-full text-start text-sm">
            <thead className="border-b border-[var(--border)] bg-[var(--bg)] text-xs text-[var(--text-secondary)]">
              <tr>
                <th className="px-4 py-3 text-start">{t('العميل', 'Customer')}</th>
                <th className="px-4 py-3 text-start">{t('الفرع', 'Branch')}</th>
                <th className="px-4 py-3 text-start">{t('الصافي', 'Net Amount')}</th>
                <th className="px-4 py-3 text-start">{t('النقاط', 'Points')}</th>
                <th className="px-4 py-3 text-start">{t('الحالة', 'Status')}</th>
                <th className="px-4 py-3 text-start">{t('التاريخ', 'Date')}</th>
                {canRefund && (
                  <th className="px-4 py-3 text-end">{t('إجراء', 'Action')}</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {purchases.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-3.5 font-medium">
                    {p.customer?.fullName ?? '—'}
                  </td>
                  <td className="px-4 py-3.5 text-xs text-[var(--text-secondary)]">
                    {p.branch?.name ?? '—'}
                  </td>
                  <td className="px-4 py-3.5 font-semibold">
                    {p.netEligibleAmount} {p.currency}
                  </td>
                  <td className="px-4 py-3.5 font-semibold text-[var(--primary)]">
                    +{p.pointsEarned}
                  </td>
                  <td className="px-4 py-3.5">
                    <StatusBadge status={p.status} />
                  </td>
                  <td className="px-4 py-3.5 text-xs text-[var(--text-secondary)]">
                    {new Date(p.createdAt).toLocaleString()}
                  </td>
                  {canRefund && (
                    <td className="px-4 py-3.5 text-end">
                      {p.status === 'COMPLETED' && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setRefundTarget(p)}
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>{t('استرداد', 'Refund')}</span>
                        </Button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* POS Record Purchase Modal */}
      <Modal
        open={posOpen}
        onClose={() => {
          setPosOpen(false);
          setPosError(null);
          setPosSuccess(null);
        }}
        title={t('تسجيل عملية شراء (POS)', 'Record Purchase (POS)')}
      >
        {posError && (
          <div className="mb-3 rounded-[12px] bg-[var(--error)]/10 p-3 text-xs text-[var(--error)]">
            {posError}
          </div>
        )}
        {posSuccess && (
          <div className="mb-3 rounded-[12px] bg-[var(--success)]/12 p-3 text-xs font-medium text-[var(--success)]">
            {posSuccess}
          </div>
        )}
        <form onSubmit={handleCreatePurchase} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold">
              {t('الفرع', 'Branch')}
            </label>
            <select
              required
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              className="h-11 w-full rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-3 text-sm"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold">
              {t('رمز QR العميل (cu_...) أو معرف العميل UUID', 'Customer QR (cu_...) or Customer UUID')}
            </label>
            <input
              type="text"
              required
              value={customerInput}
              onChange={(e) => setCustomerInput(e.target.value)}
              placeholder="cu_..."
              className="h-11 w-full rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-3.5 font-mono text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold">
                {t('الإجمالي (EGP)', 'Gross Amount (EGP)')}
              </label>
              <input
                type="text"
                required
                value={grossAmount}
                onChange={(e) => setGrossAmount(e.target.value)}
                placeholder="150.00"
                className="h-11 w-full rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">
                {t('الخصم (EGP)', 'Discount (EGP)')}
              </label>
              <input
                type="text"
                value={discountAmount}
                onChange={(e) => setDiscountAmount(e.target.value)}
                placeholder="0.00"
                className="h-11 w-full rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setPosOpen(false)}
            >
              {t('إغلاق', 'Close')}
            </Button>
            <Button type="submit" loading={posSubmitting}>
              {t('تأكيد الشراء', 'Confirm Purchase')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Refund Confirm Dialog */}
      <ConfirmDialog
        open={Boolean(refundTarget)}
        onClose={() => setRefundTarget(null)}
        onConfirm={handleConfirmRefund}
        loading={refundLoading}
        title={t('تأكيد استرداد عملية الشراء', 'Confirm Purchase Refund')}
        description={t(
          'سيتم عكس النقاط أو التقدم المكتسب من هذه العملية عبر حركة استرداد غير قابلة للحذف. هل أنت متأكد؟',
          'This will reverse all loyalty points/progress earned from this purchase via an immutable ledger reversal. Continue?',
        )}
        confirmLabel={t('نعم، تنفيذ الاسترداد', 'Confirm Refund')}
        cancelLabel={t('إلغاء', 'Cancel')}
      />
    </div>
  );
}
