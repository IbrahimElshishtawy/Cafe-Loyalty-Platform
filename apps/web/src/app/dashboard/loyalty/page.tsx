'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Edit2, Gift, Plus, Power, Settings2, Sparkles } from 'lucide-react';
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
  LoyaltyProgramItem,
  LoyaltyProgramType,
  PaginatedResponse,
  RewardItem,
  RewardStatus,
} from '@/types/api';

export default function LoyaltyAndRewardsPage() {
  const { t } = useAppPreferences();
  const { activeCafe, activeTenant } = useAuth();

  const [activeProgram, setActiveProgram] =
    useState<LoyaltyProgramItem | null>(null);
  const [rewards, setRewards] = useState<RewardItem[]>([]);
  const [branches, setBranches] = useState<BranchItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);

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

  // Create/Edit Reward modal
  const [rewardModalOpen, setRewardModalOpen] = useState(false);
  const [editingReward, setEditingReward] = useState<RewardItem | null>(null);
  const [rewardName, setRewardName] = useState('');
  const [rewardDesc, setRewardDesc] = useState('');
  const [pointsRequired, setPointsRequired] = useState('100');
  const [requiredVisits, setRequiredVisits] = useState('');
  const [requiredSpending, setRequiredSpending] = useState('');
  const [rewardStatus, setRewardStatus] = useState<RewardStatus>('ACTIVE');
  const [rewardError, setRewardError] = useState<string | null>(null);
  const [rewardSaving, setRewardSaving] = useState(false);

  // Toggle reward status confirm
  const [toggleRewardTarget, setToggleRewardTarget] =
    useState<RewardItem | null>(null);
  const [toggleRewardLoading, setToggleRewardLoading] = useState(false);

  // Redeem modal
  const [redeemTarget, setRedeemTarget] = useState<RewardItem | null>(null);
  const [redeemBranchId, setRedeemBranchId] = useState('');
  const [redeemCustomer, setRedeemCustomer] = useState('');
  const [redeemMsg, setRedeemMsg] = useState<string | null>(null);
  const [redeemError, setRedeemError] = useState<string | null>(null);
  const [redeemSaving, setRedeemSaving] = useState(false);
  const requestSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const canManage =
    activeTenant?.role === 'OWNER' || activeTenant?.role === 'MANAGER';

  const loadData = useCallback(async () => {
    if (!activeCafe) {
      setActiveProgram(null);
      setRewards([]);
      setBranches([]);
      setRedeemBranchId('');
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
    setActiveProgram(null);
    setRewards([]);
    setBranches([]);

    try {
      const [pRes, rRes, bRes] = await Promise.all([
        apiRequest<{ activeProgram: LoyaltyProgramItem | null }>(
          `/loyalty/programs/cafe/${activeCafe.id}`,
          { signal: controller.signal },
        ),
        apiRequest<PaginatedResponse<RewardItem>>(
          `/rewards/cafe/${activeCafe.id}?limit=50`,
          { signal: controller.signal },
        ),
        apiRequest<PaginatedResponse<BranchItem>>(
          `/cafes/${activeCafe.id}/branches?limit=50`,
          { signal: controller.signal },
        ),
      ]);
      if (seq !== requestSeqRef.current) return;

      setActiveProgram(pRes.activeProgram);
      setRewards(rRes.data);
      setBranches(bRes.data);
      setRedeemBranchId((prev) => {
        if (prev && bRes.data.some((b) => b.id === prev)) return prev;
        if (
          activeTenant?.branchId &&
          bRes.data.some((b) => b.id === activeTenant.branchId)
        ) {
          return activeTenant.branchId;
        }
        return bRes.data[0]?.id ?? '';
      });
      if (pRes.activeProgram) {
        setProgName(pRes.activeProgram.name);
        setProgType(pRes.activeProgram.type);
      }
    } catch (err) {
      if (isAbortError(err) || seq !== requestSeqRef.current) return;
      setActiveProgram(null);
      setRewards([]);
      setBranches([]);
      setRedeemBranchId('');
      setPageError(formatApiError(err, t));
    } finally {
      if (seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, [activeCafe, activeTenant?.branchId, t]);

  useEffect(() => {
    setProgModalOpen(false);
    setRewardModalOpen(false);
    setEditingReward(null);
    setToggleRewardTarget(null);
    setRedeemTarget(null);
  }, [activeCafe?.id]);

  useEffect(() => {
    loadData();
    return () => {
      abortRef.current?.abort();
    };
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
      setProgError(formatApiError(err, t));
    } finally {
      setProgSaving(false);
    }
  };

  const openCreateRewardModal = () => {
    setEditingReward(null);
    setRewardName('');
    setRewardDesc('');
    setPointsRequired('100');
    setRequiredVisits('');
    setRequiredSpending('');
    setRewardStatus('ACTIVE');
    setRewardError(null);
    setRewardModalOpen(true);
  };

  const openEditRewardModal = (r: RewardItem) => {
    setEditingReward(r);
    setRewardName(r.name);
    setRewardDesc(r.description ?? '');
    setPointsRequired(String(r.pointsRequired ?? 0));
    setRequiredVisits(r.requiredVisits ? String(r.requiredVisits) : '');
    setRequiredSpending(r.requiredSpending ?? '');
    setRewardStatus(r.status);
    setRewardError(null);
    setRewardModalOpen(true);
  };

  const handleSaveReward = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCafe) return;
    setRewardError(null);

    if (!rewardName.trim()) {
      setRewardError(t('اسم المكافأة مطلوب', 'Reward name is required'));
      return;
    }

    setRewardSaving(true);
    try {
      if (editingReward) {
        await apiRequest(`/rewards/${editingReward.id}`, {
          method: 'PATCH',
          body: {
            name: rewardName.trim(),
            description: rewardDesc.trim() || undefined,
            status: rewardStatus,
            pointsRequired:
              activeProgram?.type === 'POINTS_BASED' || !activeProgram
                ? Number(pointsRequired) || 0
                : undefined,
            requiredVisits:
              activeProgram?.type === 'VISITS_BASED' && requiredVisits
                ? Number(requiredVisits)
                : undefined,
            requiredSpending:
              activeProgram?.type === 'SPENDING_BASED' && requiredSpending
                ? requiredSpending
                : undefined,
          },
        });
      } else {
        await apiRequest('/rewards', {
          method: 'POST',
          body: {
            cafeId: activeCafe.id,
            loyaltyProgramId: activeProgram?.id,
            name: rewardName.trim(),
            description: rewardDesc.trim() || undefined,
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
      }
      setRewardModalOpen(false);
      setEditingReward(null);
      setRewardName('');
      setRewardDesc('');
      await loadData();
    } catch (err) {
      setRewardError(formatApiError(err, t));
    } finally {
      setRewardSaving(false);
    }
  };

  const handleToggleRewardStatus = async (r: RewardItem) => {
    const nextStatus: RewardStatus = r.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    setToggleRewardLoading(true);
    setPageError(null);
    try {
      await apiRequest(`/rewards/${r.id}`, {
        method: 'PATCH',
        body: { status: nextStatus },
      });
      setToggleRewardTarget(null);
      await loadData();
    } catch (err) {
      setToggleRewardTarget(null);
      setPageError(formatApiError(err, t));
    } finally {
      setToggleRewardLoading(false);
    }
  };

  const handleRedeem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!redeemTarget) return;
    setRedeemError(null);
    setRedeemMsg(null);
    setRedeemSaving(true);
    try {
      if (!redeemBranchId || !branches.some((b) => b.id === redeemBranchId)) {
        throw new Error(
          t('يرجى اختيار فرع صالح', 'Please select a valid branch'),
        );
      }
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
      setRedeemError(formatApiError(err, t));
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
              <Button size="sm" onClick={openCreateRewardModal}>
                <Plus className="h-4 w-4" />
                <span>{t('إضافة مكافأة', 'Add Reward')}</span>
              </Button>
            </>
          )
        }
      />

      {pageError && (
        <ErrorBanner
          message={pageError}
          onRetry={loadData}
          retryLabel={t('إعادة المحاولة', 'Retry')}
        />
      )}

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

                    <div className="mt-4 flex flex-wrap gap-2">
                      {r.status === 'ACTIVE' && (
                        <Button
                          variant="secondary"
                          size="sm"
                          className="flex-1"
                          onClick={() => {
                            setRedeemTarget(r);
                            setRedeemError(null);
                            setRedeemMsg(null);
                          }}
                        >
                          {t('استبدال لعميل (POS)', 'Redeem for Customer')}
                        </Button>
                      )}
                      {canManage && (
                        <>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openEditRewardModal(r)}
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                            <span>{t('تعديل', 'Edit')}</span>
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              if (r.status === 'ACTIVE') {
                                setToggleRewardTarget(r);
                              } else {
                                handleToggleRewardStatus(r);
                              }
                            }}
                          >
                            <Power className="h-3.5 w-3.5" />
                            <span>
                              {r.status === 'ACTIVE'
                                ? t('تعطيل', 'Deactivate')
                                : t('تفعيل', 'Activate')}
                            </span>
                          </Button>
                        </>
                      )}
                    </div>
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

      {/* Create / Edit Reward Modal */}
      <Modal
        open={rewardModalOpen}
        onClose={() => {
          setRewardModalOpen(false);
          setEditingReward(null);
        }}
        title={
          editingReward
            ? t('تعديل المكافأة', 'Edit Reward')
            : t('إضافة مكافأة جديدة', 'Create Reward')
        }
      >
        {rewardError && (
          <div className="mb-3 rounded-[12px] bg-[var(--error)]/10 p-3 text-xs text-[var(--error)]">
            {rewardError}
          </div>
        )}
        <form onSubmit={handleSaveReward} className="space-y-4">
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

          {editingReward && (
            <div>
              <label className="mb-1 block text-xs font-semibold">
                {t('الحالة', 'Status')}
              </label>
              <select
                value={rewardStatus}
                onChange={(e) => setRewardStatus(e.target.value as RewardStatus)}
                className="h-11 w-full rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-3 text-sm"
              >
                <option value="ACTIVE">ACTIVE</option>
                <option value="INACTIVE">INACTIVE</option>
                <option value="ARCHIVED">ARCHIVED</option>
              </select>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setRewardModalOpen(false);
                setEditingReward(null);
              }}
            >
              {t('إلغاء', 'Cancel')}
            </Button>
            <Button type="submit" loading={rewardSaving}>
              {editingReward
                ? t('حفظ التغييرات', 'Save Changes')
                : t('إنشاء المكافأة', 'Create Reward')}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(toggleRewardTarget)}
        onClose={() => setToggleRewardTarget(null)}
        onConfirm={() => {
          if (toggleRewardTarget) handleToggleRewardStatus(toggleRewardTarget);
        }}
        loading={toggleRewardLoading}
        title={t('تعطيل المكافأة', 'Deactivate Reward')}
        description={t(
          'لن يتمكن العملاء من استبدال هذه المكافأة حتى يتم إعادة تفعيلها. هل تريد المتابعة؟',
          'Customers will not be able to redeem this reward until reactivated. Continue?',
        )}
        confirmLabel={t('نعم، تعطيل', 'Confirm Deactivate')}
        cancelLabel={t('إلغاء', 'Cancel')}
      />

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
