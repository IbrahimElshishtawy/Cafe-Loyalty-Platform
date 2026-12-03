'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CreditCard, Search, Users } from 'lucide-react';
import {
  Button,
  ConfirmDialog,
  Drawer,
  EmptyState,
  ErrorBanner,
  LoadingSkeleton,
  PageHeader,
  StatusBadge,
} from '@/components/ui/primitives';
import { useAppPreferences } from '@/providers/app-provider';
import { useAuth } from '@/providers/auth-provider';
import { apiRequest, formatApiError, isAbortError } from '@/services/api';
import {
  CustomerLoyaltyStatus,
  MembershipItem,
  MembershipStatus,
  PaginatedResponse,
} from '@/types/api';

export default function CustomersPage() {
  const { t } = useAppPreferences();
  const { activeCafe, activeTenant } = useAuth();

  const [members, setMembers] = useState<MembershipItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);

  const [selected, setSelected] = useState<MembershipItem | null>(null);
  const [loyaltyStatus, setLoyaltyStatus] =
    useState<CustomerLoyaltyStatus | null>(null);
  const [drawerLoading, setDrawerLoading] = useState(false);
  const [drawerError, setDrawerError] = useState<string | null>(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [pendingStatusAction, setPendingStatusAction] =
    useState<MembershipStatus | null>(null);
  const requestSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const canManage =
    activeTenant?.role === 'OWNER' || activeTenant?.role === 'MANAGER';

  const fetchMembers = useCallback(async () => {
    if (!activeCafe) {
      setMembers([]);
      setTotal(0);
      setSelected(null);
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
    setMembers([]);

    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: '15',
      });
      if (search.trim()) params.set('search', search.trim());
      if (statusFilter) params.set('status', statusFilter);

      const res = await apiRequest<PaginatedResponse<MembershipItem>>(
        `/memberships/cafe/${activeCafe.id}?${params.toString()}`,
        { signal: controller.signal },
      );
      if (seq !== requestSeqRef.current) return;
      setMembers(res.data);
      setTotal(res.meta.total);
    } catch (err) {
      if (isAbortError(err) || seq !== requestSeqRef.current) return;
      setMembers([]);
      setTotal(0);
      setPageError(formatApiError(err, t));
    } finally {
      if (seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, [activeCafe, page, search, statusFilter, t]);

  useEffect(() => {
    setSelected(null);
    setLoyaltyStatus(null);
    setDrawerError(null);
  }, [activeCafe?.id]);

  useEffect(() => {
    fetchMembers();
    return () => {
      abortRef.current?.abort();
    };
  }, [fetchMembers]);

  const openCustomerDrawer = async (m: MembershipItem) => {
    setSelected(m);
    setLoyaltyStatus(null);
    setDrawerError(null);
    if (!activeCafe) return;
    setDrawerLoading(true);
    try {
      const status = await apiRequest<CustomerLoyaltyStatus>(
        `/loyalty/customers/${m.customerId}/cafe/${activeCafe.id}`,
      );
      setLoyaltyStatus(status);
    } catch (err) {
      setLoyaltyStatus(null);
      setDrawerError(formatApiError(err, t));
    } finally {
      setDrawerLoading(false);
    }
  };

  const handleStatusChange = async (newStatus: MembershipStatus) => {
    if (!selected) return;
    setUpdatingStatus(true);
    setDrawerError(null);
    try {
      const updated = await apiRequest<MembershipItem>(
        `/memberships/${selected.id}/status`,
        { method: 'PATCH', body: { status: newStatus } },
      );
      setSelected((prev) => (prev ? { ...prev, status: updated.status } : null));
      setPendingStatusAction(null);
      await fetchMembers();
    } catch (err) {
      setPendingStatusAction(null);
      setDrawerError(formatApiError(err, t));
    } finally {
      setUpdatingStatus(false);
    }
  };

  return (
    <div>
      <PageHeader
        title={t('العملاء والعضويات', 'Customers & Memberships')}
        subtitle={t(
          `إجمالي الأعضاء المسجلين: ${total}`,
          `Total registered members: ${total}`,
        )}
      />

      {/* Filter Bar */}
      <div className="mb-5 flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            placeholder={t(
              'ابحث بالاسم أو رقم الهاتف أو رقم العضوية...',
              'Search by name, phone, or membership number...',
            )}
            className="h-11 w-full rounded-[12px] border border-[var(--border)] bg-[var(--surface)] pe-4 ps-10 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => {
            setPage(1);
            setStatusFilter(e.target.value);
          }}
          className="h-11 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] px-3.5 text-sm"
        >
          <option value="">{t('كل الحالات', 'All Statuses')}</option>
          <option value="ACTIVE">ACTIVE</option>
          <option value="SUSPENDED">SUSPENDED</option>
          <option value="DEACTIVATED">DEACTIVATED</option>
        </select>
      </div>

      {pageError && (
        <ErrorBanner
          message={pageError}
          onRetry={fetchMembers}
          retryLabel={t('إعادة المحاولة', 'Retry')}
        />
      )}

      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : members.length === 0 ? (
        <EmptyState
          icon={<Users className="h-6 w-6" />}
          title={t('لا يوجد عملاء مطابقون', 'No customers found')}
          description={t(
            'عند انضمام العملاء عبر رمز QR الخاص بفرعك سيظهرون هنا فوراً.',
            'Customers who join via your branch QR code will appear here.',
          )}
        />
      ) : (
        <div className="overflow-x-auto rounded-[20px] border border-[var(--border)] bg-[var(--surface)]">
          <table className="w-full text-start text-sm">
            <thead className="border-b border-[var(--border)] bg-[var(--bg)] text-xs text-[var(--text-secondary)]">
              <tr>
                <th className="px-4 py-3 text-start">{t('العميل', 'Customer')}</th>
                <th className="px-4 py-3 text-start">
                  {t('رقم العضوية', 'Membership #')}
                </th>
                <th className="px-4 py-3 text-start">{t('الفرع', 'Branch')}</th>
                <th className="px-4 py-3 text-start">{t('الحالة', 'Status')}</th>
                <th className="px-4 py-3 text-start">
                  {t('تاريخ الانضمام', 'Joined')}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {members.map((m) => (
                <tr
                  key={m.id}
                  onClick={() => openCustomerDrawer(m)}
                  className="cursor-pointer transition-colors hover:bg-[var(--surface-muted)]/60"
                >
                  <td className="px-4 py-3.5">
                    <p className="font-semibold">{m.customer.fullName}</p>
                    <p className="text-xs text-[var(--text-secondary)]">
                      {m.customer.phone ?? m.customer.email}
                    </p>
                  </td>
                  <td className="px-4 py-3.5 font-mono text-xs">
                    {m.membershipNumber}
                  </td>
                  <td className="px-4 py-3.5 text-xs text-[var(--text-secondary)]">
                    {m.branch?.name ?? '—'}
                  </td>
                  <td className="px-4 py-3.5">
                    <StatusBadge status={m.status} />
                  </td>
                  <td className="px-4 py-3.5 text-xs text-[var(--text-secondary)]">
                    {new Date(m.joinedAt).toLocaleDateString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Customer Details Drawer */}
      <Drawer
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected?.customer.fullName ?? ''}
      >
        {selected && (
          <div className="space-y-5">
            {/* Digital Membership Card Preview */}
            <div className="rounded-[20px] bg-gradient-to-br from-[#3B2A22] to-[#6B4F3B] p-5 text-white shadow-md">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold tracking-wider text-[#D9A86C]">
                  DIGITAL MEMBERSHIP CARD
                </span>
                <CreditCard className="h-5 w-5 text-[#D9A86C]" />
              </div>
              <p className="mt-4 text-lg font-bold">{activeCafe?.name}</p>
              <p className="mt-1 text-sm opacity-90">
                {selected.customer.fullName}
              </p>
              <div className="mt-5 flex items-end justify-between">
                <span className="font-mono text-xs tracking-widest opacity-85">
                  {selected.membershipNumber}
                </span>
                <StatusBadge status={selected.status} />
              </div>
            </div>

            {drawerLoading ? (
              <LoadingSkeleton rows={2} />
            ) : (
              loyaltyStatus && (
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-[16px] border border-[var(--border)] bg-[var(--bg)] p-3.5">
                    <p className="text-xs text-[var(--text-secondary)]">
                      {t('رصيد النقاط المتاح', 'Available Points')}
                    </p>
                    <p className="mt-1 text-xl font-bold">
                      {loyaltyStatus.pointsWallet.currentBalance}
                    </p>
                  </div>
                  <div className="rounded-[16px] border border-[var(--border)] bg-[var(--bg)] p-3.5">
                    <p className="text-xs text-[var(--text-secondary)]">
                      {t('زيارات مؤهلة', 'Qualifying Visits')}
                    </p>
                    <p className="mt-1 text-xl font-bold">
                      {loyaltyStatus.progress.qualifyingVisitsCount}
                    </p>
                  </div>
                  <div className="col-span-2 rounded-[16px] border border-[var(--border)] bg-[var(--bg)] p-3.5">
                    <p className="text-xs text-[var(--text-secondary)]">
                      {t('الإنفاق المؤهل الحالي', 'Qualifying Spending')}
                    </p>
                    <p className="mt-1 text-xl font-bold">
                      {loyaltyStatus.progress.qualifyingSpendingAmount} EGP
                    </p>
                  </div>
                </div>
              )
            )}

            {drawerError && (
              <ErrorBanner message={drawerError} />
            )}

            {canManage && (
              <div className="border-t border-[var(--border)] pt-4">
                <p className="mb-2.5 text-xs font-semibold text-[var(--text-secondary)]">
                  {t('إدارة حالة العضوية', 'Membership Controls')}
                </p>
                <div className="flex flex-wrap gap-2">
                  {selected.status !== 'ACTIVE' && (
                    <Button
                      size="sm"
                      loading={updatingStatus}
                      onClick={() => handleStatusChange('ACTIVE')}
                    >
                      {t('تفعيل العضوية', 'Activate')}
                    </Button>
                  )}
                  {selected.status !== 'SUSPENDED' && (
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={updatingStatus}
                      onClick={() => setPendingStatusAction('SUSPENDED')}
                    >
                      {t('إيقاف مؤقت', 'Suspend')}
                    </Button>
                  )}
                  {selected.status !== 'DEACTIVATED' && (
                    <Button
                      size="sm"
                      variant="danger"
                      loading={updatingStatus}
                      onClick={() => setPendingStatusAction('DEACTIVATED')}
                    >
                      {t('تعطيل العضوية', 'Deactivate')}
                    </Button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </Drawer>

      <ConfirmDialog
        open={Boolean(pendingStatusAction)}
        onClose={() => setPendingStatusAction(null)}
        onConfirm={() => {
          if (pendingStatusAction) handleStatusChange(pendingStatusAction);
        }}
        loading={updatingStatus}
        title={
          pendingStatusAction === 'DEACTIVATED'
            ? t('تأكيد تعطيل العضوية', 'Confirm Membership Deactivation')
            : t('تأكيد إيقاف العضوية مؤقتاً', 'Confirm Membership Suspension')
        }
        description={
          pendingStatusAction === 'DEACTIVATED'
            ? t(
                'سيتم تعطيل عضوية العميل في هذا الكافيه ولن يتمكن من كسب أو استبدال المكافآت حتى إعادة التفعيل. هل تريد المتابعة؟',
                'This will deactivate the customer membership in this cafe and block earning/redeeming until reactivated. Continue?',
              )
            : t(
                'سيتم إيقاف عضوية العميل مؤقتاً. هل تريد المتابعة؟',
                'This will temporarily suspend the customer membership. Continue?',
              )
        }
        confirmLabel={
          pendingStatusAction === 'DEACTIVATED'
            ? t('نعم، تعطيل العضوية', 'Confirm Deactivate')
            : t('نعم، إيقاف مؤقت', 'Confirm Suspend')
        }
        cancelLabel={t('إلغاء', 'Cancel')}
      />
    </div>
  );
}
