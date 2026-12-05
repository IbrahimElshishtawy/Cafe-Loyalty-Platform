'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Coffee, Printer, RefreshCw, ShieldAlert } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
  LoadingSkeleton,
  PageHeader,
} from '@/components/ui/primitives';
import { useAppPreferences } from '@/providers/app-provider';
import { useAuth } from '@/providers/auth-provider';
import { apiRequest, formatApiError, isAbortError } from '@/services/api';
import { BranchItem, BranchQrResponse, IssuedVisitPassResponse, PaginatedResponse } from '@/types/api';

export default function QrManagementPage() {
  const { t } = useAppPreferences();
  const { activeCafe, activeTenant } = useAuth();

  const [branches, setBranches] = useState<BranchItem[]>([]);
  const [selectedBranchId, setSelectedBranchId] = useState<string>('');
  const [qrData, setQrData] = useState<BranchQrResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);
  const [reissueOpen, setReissueOpen] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [fallbackCodeInput, setFallbackCodeInput] = useState('');
  const [issuedPass, setIssuedPass] = useState<IssuedVisitPassResponse | null>(null);
  const [fallbackError, setFallbackError] = useState<string | null>(null);
  const [fallbackLoading, setFallbackLoading] = useState(false);
  const branchReqSeqRef = useRef(0);
  const qrReqSeqRef = useRef(0);
  const branchAbortRef = useRef<AbortController | null>(null);
  const qrAbortRef = useRef<AbortController | null>(null);

  const canManage =
    activeTenant?.role === 'OWNER' || activeTenant?.role === 'MANAGER';

  const loadBranches = useCallback(async () => {
    if (!activeCafe) {
      setBranches([]);
      setSelectedBranchId('');
      setQrData(null);
      setPageError(null);
      setLoading(false);
      return;
    }

    branchAbortRef.current?.abort();
    qrAbortRef.current?.abort();
    const seq = ++branchReqSeqRef.current;
    const controller = new AbortController();
    branchAbortRef.current = controller;
    setLoading(true);
    setPageError(null);
    setBranches([]);
    setQrData(null);

    try {
      const res = await apiRequest<PaginatedResponse<BranchItem>>(
        `/cafes/${activeCafe.id}/branches?limit=50`,
        { signal: controller.signal },
      );
      if (seq !== branchReqSeqRef.current) return;
      setBranches(res.data);
      let nextBranchId = '';
      setSelectedBranchId((prev) => {
        if (prev && res.data.some((b) => b.id === prev)) {
          nextBranchId = prev;
          return prev;
        }
        nextBranchId =
          activeTenant?.branchId &&
          res.data.some((b) => b.id === activeTenant.branchId)
            ? activeTenant.branchId
            : res.data[0]?.id ?? '';
        return nextBranchId;
      });
      if (!nextBranchId) setLoading(false);
    } catch (err) {
      if (isAbortError(err) || seq !== branchReqSeqRef.current) return;
      setBranches([]);
      setSelectedBranchId('');
      setQrData(null);
      setPageError(formatApiError(err, t));
      setLoading(false);
    }
  }, [activeCafe, activeTenant?.branchId, t]);

  useEffect(() => {
    loadBranches();
    return () => {
      branchAbortRef.current?.abort();
      qrAbortRef.current?.abort();
    };
  }, [loadBranches]);

  const fetchBranchQr = useCallback(
    async (branchId: string) => {
      qrAbortRef.current?.abort();
      const controller = new AbortController();
      qrAbortRef.current = controller;
      const seq = ++qrReqSeqRef.current;
      setLoading(true);
      setPageError(null);
      setQrData(null);
      try {
        const data = await apiRequest<BranchQrResponse>(
          `/qr/branches/${branchId}`,
          { signal: controller.signal },
        );
        if (seq !== qrReqSeqRef.current) return;
        setQrData(data);
      } catch (err) {
        if (isAbortError(err) || seq !== qrReqSeqRef.current) return;
        setQrData(null);
        setPageError(formatApiError(err, t));
      } finally {
        if (seq === qrReqSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [t],
  );

  useEffect(() => {
    if (selectedBranchId) {
      fetchBranchQr(selectedBranchId);
    }
    return () => {
      qrAbortRef.current?.abort();
    };
  }, [selectedBranchId, fetchBranchQr]);

  const handleReissue = async () => {
    if (!selectedBranchId) return;
    setActionLoading(true);
    setPageError(null);
    try {
      const data = await apiRequest<BranchQrResponse>(
        `/qr/branches/${selectedBranchId}/reissue`,
        { method: 'POST' },
      );
      setQrData(data);
      setReissueOpen(false);
    } catch (err) {
      setReissueOpen(false);
      setPageError(formatApiError(err, t));
    } finally {
      setActionLoading(false);
    }
  };

  const handleIssueFallbackPass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fallbackCodeInput.trim()) return;
    setFallbackLoading(true);
    setFallbackError(null);
    setIssuedPass(null);
    try {
      const res = await apiRequest<IssuedVisitPassResponse>(
        '/checkin/fallback/issue-pass',
        {
          method: 'POST',
          body: { fallbackCode: fallbackCodeInput.trim() },
        },
      );
      setIssuedPass(res);
      setFallbackCodeInput('');
    } catch (err) {
      setFallbackError(formatApiError(err, t));
    } finally {
      setFallbackLoading(false);
    }
  };

  const selectedBranch = branches.find((b) => b.id === selectedBranchId);
  const publicCheckinUrl =
    qrData?.publicCheckinPath && typeof window !== 'undefined'
      ? `${window.location.origin}${qrData.publicCheckinPath}`
      : qrData?.publicCheckinPath ?? qrData?.qrCode ?? '';

  return (
    <div>
      <div className="no-print">
        <PageHeader
          title={t('إدارة رموز QR', 'QR Management')}
          subtitle={t(
            'اطبع رمز QR الدائم لكل فرع ليتمكن العملاء من الانضمام وبدء الزيارات فوراً',
            'Print each branch permanent QR code for customer onboarding and visits',
          )}
          action={
            qrData && (
              <>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => window.print()}
                >
                  <Printer className="h-4 w-4" />
                  <span>{t('طباعة البوستر', 'Print Poster')}</span>
                </Button>
                {canManage && (
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => setReissueOpen(true)}
                  >
                    <RefreshCw className="h-4 w-4" />
                    <span>{t('إعادة إصدار QR', 'Reissue QR')}</span>
                  </Button>
                )}
              </>
            )
          }
        />

        {branches.length > 0 && (
          <div className="mb-6 max-w-xs">
            <label className="mb-1.5 block text-xs font-semibold text-[var(--text-secondary)]">
              {t('اختر الفرع', 'Select Branch')}
            </label>
            <select
              value={selectedBranchId}
              onChange={(e) => setSelectedBranchId(e.target.value)}
              className="h-11 w-full rounded-[12px] border border-[var(--border)] bg-[var(--surface)] px-3.5 text-sm"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {pageError && (
        <div className="no-print">
          <ErrorBanner
            message={pageError}
            onRetry={() =>
              selectedBranchId ? fetchBranchQr(selectedBranchId) : loadBranches()
            }
            retryLabel={t('إعادة المحاولة', 'Retry')}
          />
        </div>
      )}

      {loading ? (
        <LoadingSkeleton rows={3} />
      ) : !qrData ? (
        <EmptyState
          title={t('لا يوجد فرع محدد', 'No Branch Available')}
          description={t(
            'أضف فرعاً أولاً لتوليد رمز QR الدائم الخاص به.',
            'Add a branch first to generate its static QR code.',
          )}
        />
      ) : (
        <div className="mx-auto max-w-md rounded-[24px] border border-[var(--border)] bg-[var(--surface)] p-8 text-center shadow-sm">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-[14px] bg-[#3B2A22] text-[#D9A86C]">
            <Coffee className="h-6 w-6" />
          </div>
          <h2 className="text-xl font-bold text-[var(--text-primary)]">
            {activeCafe?.name}
          </h2>
          <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
            {selectedBranch?.name}
          </p>

          <div className="my-6 inline-block rounded-[20px] border-2 border-[#D9A86C]/50 bg-white p-5 shadow-xs">
            <QRCodeSVG
              value={publicCheckinUrl || qrData.qrCode}
              size={220}
              fgColor="#3B2A22"
              bgColor="#FFFFFF"
              level="H"
            />
          </div>

          <p className="text-sm font-semibold text-[var(--text-primary)]">
            {t(
              'امسح الرمز للانضمام لبرنامج الولاء وتسجيل زيارتك',
              'Scan to join our loyalty club & check in',
            )}
          </p>
          <p className="no-print mt-3 break-all rounded-[10px] bg-[var(--surface-muted)] px-3 py-2 font-mono text-[11px] text-[var(--text-secondary)]">
            {publicCheckinUrl || qrData.qrCode}
          </p>

          <div className="no-print mt-4 flex items-center justify-center gap-2 text-xs text-[var(--text-secondary)]">
            <ShieldAlert className="h-4 w-4 text-[var(--accent)]" />
            <span>
              {t(
                'رابط عام بدون أسرار — لا يكشف أي بيانات داخلية',
                'Secret-free public URL — exposes zero internal IDs or secrets',
              )}
            </span>
          </div>
        </div>
      )}

      {/* Cashier Fallback Approval Panel */}
      <div className="no-print mx-auto mt-8 max-w-md rounded-[24px] border border-[var(--border)] bg-[var(--surface)] p-6 shadow-sm">
        <h3 className="text-base font-bold text-[var(--text-primary)]">
          {t('مساعدة الكاشير (تصريح زيارة مؤقت)', 'Cashier Fallback — Issue Visit Pass')}
        </h3>
        <p className="mt-1 text-xs text-[var(--text-secondary)]">
          {t(
            'أدخل رمز المساعدة المؤقت المعروض على شاشة العميل لإصدار تصريح زيارة صالح لمرة واحدة.',
            'Enter the customer’s temporary fallback QR code to issue a single-use, branch-scoped Visit Pass.',
          )}
        </p>

        <form onSubmit={handleIssueFallbackPass} className="mt-4 space-y-3">
          <input
            type="text"
            value={fallbackCodeInput}
            onChange={(e) => setFallbackCodeInput(e.target.value)}
            placeholder="fb_..."
            className="h-11 w-full rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-3.5 font-mono text-xs"
          />
          <Button
            type="submit"
            disabled={fallbackLoading || !fallbackCodeInput.trim()}
            className="w-full"
          >
            {fallbackLoading
              ? t('جاري التحقق...', 'Validating...')
              : t('تأكيد الزيارة وإصدار التصريح', 'Confirm Visit & Issue Pass')}
          </Button>
        </form>

        {fallbackError && (
          <p className="mt-3 text-xs text-red-600">{fallbackError}</p>
        )}

        {issuedPass && (
          <div className="mt-4 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs">
            <p className="font-bold text-emerald-700 dark:text-emerald-300">
              {t(
                `تم إصدار تصريح الزيارة للعميل: ${issuedPass.customerDisplayName}`,
                `Visit Pass issued for: ${issuedPass.customerDisplayName}`,
              )}
            </p>
            <p className="mt-1.5 font-mono break-all text-[11px] text-[var(--text-primary)]">
              {issuedPass.passToken}
            </p>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={reissueOpen}
        onClose={() => setReissueOpen(false)}
        onConfirm={handleReissue}
        loading={actionLoading}
        title={t('إعادة إصدار رمز QR للفرع', 'Reissue Branch Static QR')}
        description={t(
          'سيتم إبطال الرمز القديم فوراً ولن يعمل بعد الآن، وستحتاج لطباعة الرمز الجديد. هل تريد المتابعة؟',
          'The previous QR code will be immediately revoked and stop working. You will need to reprint the new code. Continue?',
        )}
        confirmLabel={t('نعم، إعادة الإصدار', 'Reissue QR')}
        cancelLabel={t('إلغاء', 'Cancel')}
      />
    </div>
  );
}
