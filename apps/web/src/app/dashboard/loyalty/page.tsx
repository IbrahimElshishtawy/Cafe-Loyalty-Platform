'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Gift, Plus, Settings2, Sparkles } from 'lucide-react';
import {
  Button,
  EmptyState,
  LoadingSkeleton,
  Modal,
  PageHeader,
  StatusBadge,
} from '@/components/ui/primitives';
import { useAppPreferences } from '@/providers/app-provider';
import { useAuth } from '@/providers/auth-provider';
import { apiRequest } from '@/services/api';
import {
  BranchItem,
  LoyaltyProgramItem,
  LoyaltyProgramType,
  PaginatedResponse,
  RewardItem,
} from '@/types/api';

export default function LoyaltyAndRewardsPage() {
  const { t } = useAppPreferences();
  const { activeCafe, activeTenant } = useAuth();

  const [activeProgram, setActiveProgram] =
    useState<LoyaltyProgramItem | null>(null);
  const [rewards, setRewards] = useState<RewardItem[]>([]);
  const [branches, setBranches] = useState<BranchItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Program modal
  const [progModalOpen, setProgModalOpen] = useState(false);
  const [progName, setProgName] = useState('Cafe Loyalty Program');
  const [progType, setProgType] = useState<LoyaltyProgramType>('POINTS_BASED');
  const [amountPerPoint, setAmountPerPoint] = useState('10.00');
  const [minPurchaseAmount, setMinPurchaseAmount] = useState('20.00');
  const [requiredPurchases, setRequiredPurchases] = useState('5');
  const [spendingThreshold, setSpendingThreshold] = useState('1000.00');
  const [confirmTypeChange, setConfirmTypeChange] = useState(false);
  const [progError, setProgError] = useState<string | null>(null);
  const [progSaving, setProgSaving] = useState(false);

  // Reward modal
  const [rewardModalOpen, setRewardModalOpen] = useState(false);
  const [rewardName, setRewardName] = useState('');
  const [rewardDesc, setRewardDesc] = useState('');
  const [pointsRequired, setPointsRequired] = useState('100');
  const [requiredVisits, setRequiredVisits] = useState('');
  const [requiredSpending, setRequiredSpending] = useState('');
  const [rewardError, setRewardError] = useState<string | null>(null);
  const [rewardSaving, setRewardSaving] = useState(false);

  // Redeem modal
  const [redeemTarget, setRedeemTarget] = useState<RewardItem | null>(null);
  const [redeemBranchId, setRedeemBranchId] = useState('');
  const [redeemCustomer, setRedeemCustomer] = useState('');
  const [redeemMsg, setRedeemMsg] = useState<string | null>(null);
  const [redeemError, setRedeemError] = useState<string | null>(null);
  const [redeemSaving, setRedeemSaving] = useState(false);

  const canManage =
    activeTenant?.role === 'OWNER' || activeTenant?.role === 'MANAGER';

  const loadData = useCallback(async () => {
    if (!activeCafe) return;
    setLoading(true);
    try {
      const [pRes, rRes, bRes] = await Promise.all([
        apiRequest<{ activeProgram: LoyaltyProgramItem | null }>(
          `/loyalty/programs/cafe/${activeCafe.id}`,
        ),
        apiRequest<PaginatedResponse<RewardItem>>(
          `/rewards/cafe/${activeCafe.id}?limit=50`,
        ),
        apiRequest<PaginatedResponse<BranchItem>>(
          `/cafes/${activeCafe.id}/branches?limit=50`,
        ),
      ]);
      setActiveProgram(pRes.activeProgram);
      setRewards(rRes.data);
      setBranches(bRes.data);
      if (bRes.data[0] && !redeemBranchId) {
        setRedeemBranchId(bRes.data[0].id);
      }
      if (pRes.activeProgram) {
        setProgName(pRes.activeProgram.name);
        setProgType(pRes.activeProgram.type);
      }
    } finally {
      setLoading(false);
    }
  }, [activeCafe, redeemBranchId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSaveProgram = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCafe) return;
    setProgError(null);
    setProgSaving(true);

    const configuration =
      progType === 'POINTS_BASED'
        ? {
            amountPerPoint,
            pointsPerUnit: 1,
            minPurchaseAmount,
            roundingPolicy: 'FLOOR',
            currency: 'EGP',
          }
        : progType === 'VISITS_BASED'
          ? {
              requiredQualifyingPurchases: Number(requiredPurchases) || 5,
              minPurchaseAmount,
              onePurchaseCountsAsOneVisit: true,
              allowQrVisitWithoutPurchase: false,
              resetPolicy: 'RESET_ON_REDEEM',
              currency: 'EGP',
            }
          : {
              spendingThreshold,
              minPurchaseAmount,
              resetPolicy: 'DEDUCT_THRESHOLD',
              currency: 'EGP',
            };

    try {
      if (activeProgram) {
        await apiRequest(`/loyalty/programs/${activeProgram.id}`, {
          method: 'PATCH',
          body: {
            name: progName,
            type: progType,
            confirmTypeChange:
              progType !== activeProgram.type ? confirmTypeChange : undefined,
            configuration,
          },
        });
      } else {
        await apiRequest('/loyalty/programs', {
          method: 'POST',
          body: {
            cafeId: activeCafe.id,
            name: progName,
            type: progType,
            configuration,
          },
        });
      }
      setProgModalOpen(false);
      await loadData();
    } catch (err) {
      setProgError(err instanceof Error ? err.message : 'Failed to save program');
    } finally {
      setProgSaving(false);
    }
  };

  const handleCreateReward = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCafe) return;
    setRewardError(null);
    setRewardSaving(true);
    try {
      await apiRequest('/rewards', {
        method: 'POST',
        body: {
          cafeId: activeCafe.id,
          loyaltyProgramId: activeProgram?.id,
          name: rewardName,
          description: rewardDesc || undefined,
          pointsRequired:
            activeProgram?.type === 'POINTS_BASED' || !activeProgram
              ? Number(pointsRequired) || 0
              : 0,
          requiredVisits:
            activeProgram?.type === 'VISITS_BASED'
              ? Number(requiredVisits) || 1
              : undefined,
          requiredSpending:
            activeProgram?.type === 'SPENDING_BASED' && requiredSpending
              ? requiredSpending
              : undefined,
        },
      });
      setRewardModalOpen(false);
      setRewardName('');
      setRewardDesc('');
      await loadData();
    } catch (err) {
      setRewardError(
        err instanceof Error ? err.message : 'Failed to create reward',
      );
    } finally {
      setRewardSaving(false);
    }
  };

  const handleRedeem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!redeemTarget) return;
    setRedeemError(null);
    setRedeemMsg(null);
    setRedeemSaving(true);
    try {
      const trimmed = redeemCustomer.trim();
      const isQr = trimmed.startsWith('cu_');
      await apiRequest('/rewards/redeem', {
        method: 'POST',
        body: {
          branchId: redeemBranchId,
          rewardId: redeemTarget.id,
          ...(isQr ? { customerQrCode: trimmed } : { customerId: trimmed }),
          idempotencyKey: `web-redeem-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        },
      });
      setRedeemMsg(t('تم استبدال المكافأة بنجاح!', 'Reward redeemed successfully!'));
      setRedeemCustomer('');
    } catch (err) {
      setRedeemError(err instanceof Error ? err.message : 'Redemption failed');
    } finally {
      setRedeemSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        title={t('برنامج الولاء والمكافآت', 'Loyalty Program & Rewards')}
        subtitle={t(
          'إعداد قواعد النقاط أو الزيارات أو الإنفاق وإدارة كتالوج المكافآت',
          'Configure independent loyalty rules and manage redeemable rewards',
        )}
        action={
          canManage && (
            <>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setProgModalOpen(true)}
              >
                <Settings2 className="h-4 w-4" />
                <span>
                  {activeProgram
                    ? t('تعديل البرنامج', 'Edit Program')
                    : t('إنشاء برنامج ولاء', 'Create Program')}
                </span>
              </Button>
              <Button size="sm" onClick={() => setRewardModalOpen(true)}>
                <Plus className="h-4 w-4" />
                <span>{t('إضافة مكافأة', 'Add Reward')}</span>
              </Button>
            </>
          )
        }
      />

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : (
        <div className="space-y-6">
          {/* Active Program Summary */}
          <div className="rounded-[20px] border border-[var(--border)] bg-[var(--surface)] p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Sparkles className="h-5 w-5 text-[var(--accent)]" />
                  <h2 className="text-lg font-bold">
                    {activeProgram
                      ? activeProgram.name
                      : t('لم يتم تفعيل برنامج ولاء بعد', 'No Active Loyalty Program')}
                  </h2>
                </div>
                {activeProgram && (
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    {t('الإصدار', 'Version')} v{activeProgram.version} ·{' '}
                    {JSON.stringify(activeProgram.configuration)}
                  </p>
                )}
              </div>
              {activeProgram && <StatusBadge status={activeProgram.type} />}
            </div>
          </div>

          {/* Rewards Grid */}
          <div>
            <h2 className="mb-3 text-base font-bold">
              {t('كتالوج المكافآت', 'Rewards Catalog')}
            </h2>
            {rewards.length === 0 ? (
              <EmptyState
                icon={<Gift className="h-6 w-6" />}
                title={t('لا توجد مكافآت بعد', 'No rewards created yet')}
                description={t(
                  'أضف مكافآت مثل "قهوة مجانية" ليبدأ عملاؤك في استبدال نقاطهم.',
                  'Add rewards like "Free Coffee" for customers to redeem.',
                )}
              />
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {rewards.map((r) => (
                  <div
                    key={r.id}
                    className="flex flex-col justify-between rounded-[20px] border border-[var(--border)] bg-[var(--surface)] p-5"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-base font-bold">{r.name}</h3>
                        <StatusBadge status={r.status} />
                      </div>
                      {r.description && (
                        <p className="mt-1.5 text-xs text-[var(--text-secondary)]">
                          {r.description}
                        </p>
                      )}
                      <div className="mt-4 flex flex-wrap gap-2 text-xs font-semibold text-[var(--primary)]">
                        {r.pointsRequired > 0 && (
                          <span className="rounded-full bg-[var(--accent)]/18 px-3 py-1">
                            {r.pointsRequired} {t('نقطة', 'pts')}
                          </span>
                        )}
                        {r.requiredVisits && (
                          <span className="rounded-full bg-[var(--success)]/12 px-3 py-1 text-[var(--success)]">
                            {r.requiredVisits} {t('زيارات', 'visits')}
                          </span>
                        )}
                        {r.requiredSpending && (
                          <span className="rounded-full bg-[var(--surface-muted)] px-3 py-1">
                            {r.requiredSpending} EGP
                          </span>
                        )}
                      </div>
                    </div>

                    {r.status === 'ACTIVE' && (
                      <Button
                        variant="secondary"
                        size="sm"
                        className="mt-4 w-full"
                        onClick={() => {
                          setRedeemTarget(r);
                          setRedeemError(null);
                          setRedeemMsg(null);
                        }}
                      >
                        {t('استبدال لعميل (POS)', 'Redeem for Customer')}
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Program Modal */}
      <Modal
        open={progModalOpen}
        onClose={() => setProgModalOpen(false)}
        title={t('إعداد برنامج الولاء', 'Configure Loyalty Program')}
      >
        {progError && (
          <div className="mb-3 rounded-[12px] bg-[var(--error)]/10 p-3 text-xs text-[var(--error)]">
            {progError}
          </div>
        )}
        <form onSubmit={handleSaveProgram} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold">
              {t('اسم البرنامج', 'Program Name')}
            </label>
            <input
              type="text"
              required
              value={progName}
              onChange={(e) => setProgName(e.target.value)}
              className="h-11 w-full rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold">
              {t('نوع البرنامج', 'Program Type')}
            </label>
            <select
              value={progType}
              onChange={(e) =>
                setProgType(e.target.value as LoyaltyProgramType)
              }
              className="h-11 w-full rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-3 text-sm"
            >
              <option value="POINTS_BASED">POINTS_BASED (نقاط مقابل الإنفاق)</option>
              <option value="VISITS_BASED">VISITS_BASED (عدد المشتريات المؤهلة)</option>
              <option value="SPENDING_BASED">SPENDING_BASED (عتبة إنفاق تراكمي)</option>
            </select>
          </div>

          {progType === 'POINTS_BASED' && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold">
                  {t('المبلغ لكل نقطة (EGP)', 'Amount per Point')}
                </label>
                <input
                  type="text"
                  required
                  value={amountPerPoint}
                  onChange={(e) => setAmountPerPoint(e.target.value)}
                  className="h-11 w-full rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-3 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">
                  {t('الحد الأدنى للشراء', 'Min Purchase')}
                </label>
                <input
                  type="text"
                  value={minPurchaseAmount}
                  onChange={(e) => setMinPurchaseAmount(e.target.value)}
                  className="h-11 w-full rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-3 text-sm"
                />
              </div>
            </div>
          )}

          {progType === 'VISITS_BASED' && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold">
                  {t('عدد المشتريات المطلوبة', 'Required Purchases')}
                </label>
                <input
                  type="number"
                  min={1}
                  required
                  value={requiredPurchases}
                  onChange={(e) => setRequiredPurchases(e.target.value)}
                  className="h-11 w-full rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-3 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">
                  {t('الحد الأدنى للشراء', 'Min Purchase')}
                </label>
                <input
                  type="text"
                  value={minPurchaseAmount}
                  onChange={(e) => setMinPurchaseAmount(e.target.value)}
                  className="h-11 w-full rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-3 text-sm"
                />
              </div>
            </div>
          )}

          {progType === 'SPENDING_BASED' && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold">
                  {t('عتبة الإنفاق (EGP)', 'Spending Threshold')}
                </label>
                <input
                  type="text"
                  required
                  value={spendingThreshold}
                  onChange={(e) => setSpendingThreshold(e.target.value)}
                  className="h-11 w-full rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-3 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">
                  {t('الحد الأدنى للشراء', 'Min Purchase')}
                </label>
                <input
                  type="text"
                  value={minPurchaseAmount}
                  onChange={(e) => setMinPurchaseAmount(e.target.value)}
                  className="h-11 w-full rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-3 text-sm"
                />
              </div>
            </div>
          )}

          {activeProgram && progType !== activeProgram.type && (
            <label className="flex items-start gap-2 rounded-[12px] bg-[var(--warning)]/12 p-3 text-xs">
              <input
                type="checkbox"
                checked={confirmTypeChange}
                onChange={(e) => setConfirmTypeChange(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                {t(
                  'أؤكد تغيير نوع البرنامج مع الاحتفاظ بالأرصدة والسجلات التاريخية دون تحويل تلقائي.',
                  'Confirm program type change (historical balances & ledger remain untouched).',
                )}
              </span>
            </label>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setProgModalOpen(false)}
            >
              {t('إلغاء', 'Cancel')}
            </Button>
            <Button type="submit" loading={progSaving}>
              {t('حفظ البرنامج', 'Save Program')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Create Reward Modal */}
      <Modal
        open={rewardModalOpen}
        onClose={() => setRewardModalOpen(false)}
        title={t('إضافة مكافأة جديدة', 'Create Reward')}
      >
        {rewardError && (
          <div className="mb-3 rounded-[12px] bg-[var(--error)]/10 p-3 text-xs text-[var(--error)]">
            {rewardError}
          </div>
        )}
        <form onSubmit={handleCreateReward} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold">
              {t('اسم المكافأة', 'Reward Name')}
            </label>
            <input
              type="text"
              required
              value={rewardName}
              onChange={(e) => setRewardName(e.target.value)}
              placeholder={t('قهوة أمريكانو مجانية', 'Free Americano')}
              className="h-11 w-full rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">
              {t('الوصف (اختياري)', 'Description (optional)')}
            </label>
            <input
              type="text"
              value={rewardDesc}
              onChange={(e) => setRewardDesc(e.target.value)}
              className="h-11 w-full rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm"
            />
          </div>

          {(!activeProgram || activeProgram.type === 'POINTS_BASED') && (
            <div>
              <label className="mb-1 block text-xs font-semibold">
                {t('النقاط المطلوبة', 'Points Required')}
              </label>
              <input
                type="number"
                min={1}
                required
                value={pointsRequired}
                onChange={(e) => setPointsRequired(e.target.value)}
                className="h-11 w-full rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm"
              />
            </div>
          )}

          {activeProgram?.type === 'VISITS_BASED' && (
            <div>
              <label className="mb-1 block text-xs font-semibold">
                {t('عدد الزيارات المؤهلة المطلوبة', 'Required Qualifying Visits')}
              </label>
              <input
                type="number"
                min={1}
                required
                value={requiredVisits}
                onChange={(e) => setRequiredVisits(e.target.value)}
                className="h-11 w-full rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm"
              />
            </div>
          )}

          {activeProgram?.type === 'SPENDING_BASED' && (
            <div>
              <label className="mb-1 block text-xs font-semibold">
                {t('الإنفاق المطلوب (EGP)', 'Required Spending (EGP)')}
              </label>
              <input
                type="text"
                required
                value={requiredSpending}
                onChange={(e) => setRequiredSpending(e.target.value)}
                placeholder="1000.00"
                className="h-11 w-full rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm"
              />
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setRewardModalOpen(false)}
            >
              {t('إلغاء', 'Cancel')}
            </Button>
            <Button type="submit" loading={rewardSaving}>
              {t('إنشاء المكافأة', 'Create Reward')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Redeem Reward Modal */}
      <Modal
        open={Boolean(redeemTarget)}
        onClose={() => setRedeemTarget(null)}
        title={t('استبدال مكافأة لعميل', 'Redeem Reward')}
      >
        {redeemError && (
          <div className="mb-3 rounded-[12px] bg-[var(--error)]/10 p-3 text-xs text-[var(--error)]">
            {redeemError}
          </div>
        )}
        {redeemMsg && (
          <div className="mb-3 rounded-[12px] bg-[var(--success)]/12 p-3 text-xs font-medium text-[var(--success)]">
            {redeemMsg}
          </div>
        )}
        <form onSubmit={handleRedeem} className="space-y-4">
          <p className="text-sm font-semibold">{redeemTarget?.name}</p>
          <div>
            <label className="mb-1 block text-xs font-semibold">
              {t('الفرع', 'Branch')}
            </label>
            <select
              required
              value={redeemBranchId}
              onChange={(e) => setRedeemBranchId(e.target.value)}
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
              {t('رمز QR العميل أو UUID', 'Customer QR (cu_...) or UUID')}
            </label>
            <input
              type="text"
              required
              value={redeemCustomer}
              onChange={(e) => setRedeemCustomer(e.target.value)}
              placeholder="cu_..."
              className="h-11 w-full rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-3.5 font-mono text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setRedeemTarget(null)}
            >
              {t('إغلاق', 'Close')}
            </Button>
            <Button type="submit" loading={redeemSaving}>
              {t('تأكيد الاستبدال', 'Confirm Redemption')}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
