'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Edit2, MapPin, Plus, Store, UserPlus } from 'lucide-react';
import {
  Button,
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
  TenantMemberItem,
  TenantRole,
} from '@/types/api';

export default function BranchesAndStaffPage() {
  const { t } = useAppPreferences();
  const { activeCafe, activeTenantId, activeTenant } = useAuth();

  const [branches, setBranches] = useState<BranchItem[]>([]);
  const [staff, setStaff] = useState<TenantMemberItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);

  const [branchModalOpen, setBranchModalOpen] = useState(false);
  const [editingBranch, setEditingBranch] = useState<BranchItem | null>(null);
  const [branchName, setBranchName] = useState('');
  const [branchAddress, setBranchAddress] = useState('');
  const [geofenceRadius, setGeofenceRadius] = useState('200');
  const [branchStatus, setBranchStatus] = useState<'ACTIVE' | 'INACTIVE'>('ACTIVE');
  const [branchError, setBranchError] = useState<string | null>(null);
  const [branchSaving, setBranchSaving] = useState(false);

  const [staffModalOpen, setStaffModalOpen] = useState(false);
  const [staffIdentifier, setStaffIdentifier] = useState('');
  const [staffRole, setStaffRole] = useState<TenantRole>('CASHIER');
  const [staffBranchId, setStaffBranchId] = useState('');
  const [staffError, setStaffError] = useState<string | null>(null);
  const [staffSaving, setStaffSaving] = useState(false);

  const [editingStaff, setEditingStaff] = useState<TenantMemberItem | null>(null);
  const [editStaffRole, setEditStaffRole] = useState<TenantRole>('CASHIER');
  const [editStaffBranchId, setEditStaffBranchId] = useState('');
  const [editStaffStatus, setEditStaffStatus] = useState('ACTIVE');
  const [editStaffError, setEditStaffError] = useState<string | null>(null);
  const [editStaffSaving, setEditStaffSaving] = useState(false);

  const requestSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const isOwner = activeTenant?.role === 'OWNER';
  const canManage =
    activeTenant?.role === 'OWNER' || activeTenant?.role === 'MANAGER';

  const loadData = useCallback(async () => {
    if (!activeCafe || !activeTenantId) {
      setBranches([]);
      setStaff([]);
      setStaffBranchId('');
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
    setBranches([]);
    setStaff([]);

    try {
      const [bRes, sRes] = await Promise.all([
        apiRequest<PaginatedResponse<BranchItem>>(
          `/cafes/${activeCafe.id}/branches?limit=50`,
          { signal: controller.signal },
        ),
        canManage
          ? apiRequest<PaginatedResponse<TenantMemberItem>>(
              `/tenants/${activeTenantId}/members?limit=50`,
              { signal: controller.signal },
            )
          : Promise.resolve({
              data: [],
              meta: { total: 0, page: 1, limit: 50, totalPages: 0 },
            }),
      ]);
      if (seq !== requestSeqRef.current) return;

      setBranches(bRes.data);
      setStaff(sRes.data);
      setStaffBranchId((prev) => {
        if (prev && bRes.data.some((b) => b.id === prev)) return prev;
        return bRes.data[0]?.id ?? '';
      });
    } catch (err) {
      if (isAbortError(err) || seq !== requestSeqRef.current) return;
      setBranches([]);
      setStaff([]);
      setStaffBranchId('');
      setPageError(formatApiError(err, t));
    } finally {
      if (seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, [activeCafe, activeTenantId, canManage, t]);

  useEffect(() => {
    setBranchModalOpen(false);
    setEditingBranch(null);
    setEditingStaff(null);
  }, [activeCafe?.id]);

  useEffect(() => {
    loadData();
    return () => {
      abortRef.current?.abort();
    };
  }, [loadData]);

  const openCreateBranchModal = () => {
    setEditingBranch(null);
    setBranchName('');
    setBranchAddress('');
    setGeofenceRadius('200');
    setBranchStatus('ACTIVE');
    setBranchError(null);
    setBranchModalOpen(true);
  };

  const openEditBranchModal = (b: BranchItem) => {
    setEditingBranch(b);
    setBranchName(b.name);
    setBranchAddress(b.address ?? '');
    setGeofenceRadius(String(b.geofenceRadius ?? 200));
    setBranchStatus(b.status);
    setBranchError(null);
    setBranchModalOpen(true);
  };

  const handleSaveBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCafe) return;
    setBranchError(null);
    setBranchSaving(true);
    try {
      if (editingBranch) {
        await apiRequest(`/branches/${editingBranch.id}`, {
          method: 'PATCH',
          body: {
            name: branchName.trim(),
            address: branchAddress.trim() || undefined,
            geofenceRadius: Number(geofenceRadius) || 200,
            status: branchStatus,
          },
        });
      } else {
        await apiRequest(`/cafes/${activeCafe.id}/branches`, {
          method: 'POST',
          body: {
            name: branchName.trim(),
            address: branchAddress.trim() || undefined,
            geofenceRadius: Number(geofenceRadius) || 200,
          },
        });
      }
      setBranchModalOpen(false);
      setEditingBranch(null);
      setBranchName('');
      setBranchAddress('');
      await loadData();
    } catch (err) {
      setBranchError(formatApiError(err, t));
    } finally {
      setBranchSaving(false);
    }
  };

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenantId) return;
    setStaffError(null);
    setStaffSaving(true);
    try {
      const effectiveBranchId =
        staffBranchId && branches.some((b) => b.id === staffBranchId)
          ? staffBranchId
          : undefined;
      if (staffRole === 'CASHIER' && !effectiveBranchId) {
        throw new Error(
          t(
            'يرجى اختيار فرع صالح للكاشير قبل الإضافة',
            'Please select a valid branch for Cashier before adding staff',
          ),
        );
      }
      await apiRequest(`/tenants/${activeTenantId}/members`, {
        method: 'POST',
        body: {
          identifier: staffIdentifier.trim(),
          role: staffRole,
          branchId: effectiveBranchId ?? null,
        },
      });
      setStaffModalOpen(false);
      setStaffIdentifier('');
      await loadData();
    } catch (err) {
      setStaffError(formatApiError(err, t));
    } finally {
      setStaffSaving(false);
    }
  };

  const openEditStaffModal = (m: TenantMemberItem) => {
    setEditingStaff(m);
    setEditStaffRole(m.role);
    setEditStaffBranchId(m.branchId ?? '');
    setEditStaffStatus(m.status);
    setEditStaffError(null);
  };

  const handleUpdateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenantId || !editingStaff) return;
    setEditStaffError(null);
    setEditStaffSaving(true);
    try {
      if (editStaffRole === 'CASHIER' && !editStaffBranchId) {
        throw new Error(
          t(
            'يرجى اختيار فرع صالح للكاشير',
            'Please select a valid branch for Cashier',
          ),
        );
      }
      await apiRequest(`/tenants/${activeTenantId}/members/${editingStaff.id}`, {
        method: 'PATCH',
        body: {
          role: editStaffRole,
          status: editStaffStatus,
          branchId: editStaffBranchId || null,
        },
      });
      setEditingStaff(null);
      await loadData();
    } catch (err) {
      setEditStaffError(formatApiError(err, t));
    } finally {
      setEditStaffSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        title={t('الفروع والموظفون', 'Branches & Staff')}
        subtitle={t(
          'إدارة فروع الكافيه وصلاحيات المديرين والكاشير',
          'Manage cafe branches and assign staff roles per branch',
        )}
        action={
          canManage && (
            <>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setStaffModalOpen(true)}
              >
                <UserPlus className="h-4 w-4" />
                <span>{t('إضافة موظف', 'Add Staff')}</span>
              </Button>
              <Button size="sm" onClick={openCreateBranchModal}>
                <Plus className="h-4 w-4" />
                <span>{t('إضافة فرع', 'Add Branch')}</span>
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
        <div className="space-y-8">
          {/* Branches Grid */}
          <section>
            <h2 className="mb-3 text-base font-bold">
              {t('الفروع', 'Branches')} ({branches.length})
            </h2>
            {branches.length === 0 ? (
              <EmptyState
                icon={<Store className="h-6 w-6" />}
                title={t('لا توجد فروع بعد', 'No branches yet')}
                description={t(
                  'أضف فرعك الأول لتوليد QR وبدء استقبال العملاء.',
                  'Add your first branch to generate a QR code and start tracking visits.',
                )}
              />
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {branches.map((b) => (
                  <div
                    key={b.id}
                    className="rounded-[20px] border border-[var(--border)] bg-[var(--surface)] p-5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-base font-bold">{b.name}</h3>
                      <StatusBadge status={b.status} />
                    </div>
                    {b.address && (
                      <p className="mt-2 flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                        <MapPin className="h-3.5 w-3.5 shrink-0" />
                        <span>{b.address}</span>
                      </p>
                    )}
                    <div className="mt-3 flex items-center justify-between gap-2">
                      <p className="text-xs text-[var(--text-secondary)]">
                        {t('نطاق Geofence:', 'Geofence Radius:')} {b.geofenceRadius}m
                      </p>
                      {canManage && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => openEditBranchModal(b)}
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                          <span>{t('تعديل', 'Edit')}</span>
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Staff Table */}
          {canManage && (
            <section>
              <h2 className="mb-3 text-base font-bold">
                {t('فريق العمل والصلاحيات', 'Staff & Permissions')} ({staff.length})
              </h2>
              <div className="overflow-x-auto rounded-[20px] border border-[var(--border)] bg-[var(--surface)]">
                <table className="w-full text-start text-sm">
                  <thead className="border-b border-[var(--border)] bg-[var(--bg)] text-xs text-[var(--text-secondary)]">
                    <tr>
                      <th className="px-4 py-3 text-start">{t('الموظف', 'Staff Member')}</th>
                      <th className="px-4 py-3 text-start">{t('الدور', 'Role')}</th>
                      <th className="px-4 py-3 text-start">{t('الفرع المخصص', 'Assigned Branch')}</th>
                      <th className="px-4 py-3 text-start">{t('الحالة', 'Status')}</th>
                      {isOwner && (
                        <th className="px-4 py-3 text-end">{t('إجراء', 'Action')}</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {staff.map((m) => (
                      <tr key={m.id}>
                        <td className="px-4 py-3.5">
                          <p className="font-semibold">{m.user.fullName}</p>
                          <p className="text-xs text-[var(--text-secondary)]">
                            {m.user.email ?? m.user.phone}
                          </p>
                        </td>
                        <td className="px-4 py-3.5">
                          <StatusBadge status={m.role} />
                        </td>
                        <td className="px-4 py-3.5 text-xs text-[var(--text-secondary)]">
                          {m.branch?.name ?? t('كل الفروع', 'All Branches')}
                        </td>
                        <td className="px-4 py-3.5">
                          <StatusBadge status={m.status} />
                        </td>
                        {isOwner && (
                          <td className="px-4 py-3.5 text-end">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => openEditStaffModal(m)}
                            >
                              <Edit2 className="h-3.5 w-3.5" />
                              <span>{t('تعديل', 'Edit')}</span>
                            </Button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}

      {/* Add / Edit Branch Modal */}
      <Modal
        open={branchModalOpen}
        onClose={() => {
          setBranchModalOpen(false);
          setEditingBranch(null);
        }}
        title={
          editingBranch
            ? t('تعديل بيانات الفرع', 'Edit Branch')
            : t('إضافة فرع جديد', 'Add New Branch')
        }
      >
        {branchError && (
          <div className="mb-3 rounded-[12px] bg-[var(--error)]/10 p-3 text-xs text-[var(--error)]">
            {branchError}
          </div>
        )}
        <form onSubmit={handleSaveBranch} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold">
              {t('اسم الفرع', 'Branch Name')}
            </label>
            <input
              type="text"
              required
              value={branchName}
              onChange={(e) => setBranchName(e.target.value)}
              placeholder={t('فرع المعادي', 'Maadi Branch')}
              className="h-11 w-full rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">
              {t('العنوان', 'Address')}
            </label>
            <input
              type="text"
              value={branchAddress}
              onChange={(e) => setBranchAddress(e.target.value)}
              className="h-11 w-full rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">
              {t('نطاق Geofence بالمتر (50 - 5000)', 'Geofence Radius (m)')}
            </label>
            <input
              type="number"
              min={50}
              max={5000}
              value={geofenceRadius}
              onChange={(e) => setGeofenceRadius(e.target.value)}
              className="h-11 w-full rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm"
            />
          </div>
          {editingBranch && (
            <div>
              <label className="mb-1 block text-xs font-semibold">
                {t('حالة الفرع', 'Branch Status')}
              </label>
              <select
                value={branchStatus}
                onChange={(e) =>
                  setBranchStatus(e.target.value as 'ACTIVE' | 'INACTIVE')
                }
                className="h-11 w-full rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-3 text-sm"
              >
                <option value="ACTIVE">ACTIVE</option>
                <option value="INACTIVE">INACTIVE</option>
              </select>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setBranchModalOpen(false);
                setEditingBranch(null);
              }}
            >
              {t('إلغاء', 'Cancel')}
            </Button>
            <Button type="submit" loading={branchSaving}>
              {editingBranch
                ? t('حفظ التغييرات', 'Save Changes')
                : t('إنشاء الفرع', 'Create Branch')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Add Staff Modal */}
      <Modal
        open={staffModalOpen}
        onClose={() => setStaffModalOpen(false)}
        title={t('إضافة موظف للكافيه', 'Add Staff Member')}
      >
        {staffError && (
          <div className="mb-3 rounded-[12px] bg-[var(--error)]/10 p-3 text-xs text-[var(--error)]">
            {staffError}
          </div>
        )}
        <form onSubmit={handleAddStaff} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold">
              {t('البريد الإلكتروني أو الهاتف (لحساب مسجل)', 'Registered User Email or Phone')}
            </label>
            <input
              type="text"
              required
              value={staffIdentifier}
              onChange={(e) => setStaffIdentifier(e.target.value)}
              placeholder="cashier@cafe.app"
              className="h-11 w-full rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">
              {t('الدور', 'Role')}
            </label>
            <select
              value={staffRole}
              onChange={(e) => setStaffRole(e.target.value as TenantRole)}
              className="h-11 w-full rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-3 text-sm"
            >
              <option value="CASHIER">CASHIER</option>
              <option value="MANAGER">MANAGER</option>
              {isOwner && <option value="OWNER">OWNER</option>}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold">
              {t('الفرع المخصص (إلزامي للكاشير)', 'Assigned Branch (required for Cashier)')}
            </label>
            <select
              value={staffBranchId}
              onChange={(e) => setStaffBranchId(e.target.value)}
              className="h-11 w-full rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-3 text-sm"
            >
              {staffRole !== 'CASHIER' && (
                <option value="">{t('كل الفروع', 'All Branches')}</option>
              )}
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setStaffModalOpen(false)}
            >
              {t('إلغاء', 'Cancel')}
            </Button>
            <Button type="submit" loading={staffSaving}>
              {t('إضافة الموظف', 'Add Staff')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit Staff Modal (OWNER only) */}
      <Modal
        open={Boolean(editingStaff)}
        onClose={() => setEditingStaff(null)}
        title={t('تعديل صلاحيات الموظف', 'Edit Staff Member')}
      >
        {editStaffError && (
          <div className="mb-3 rounded-[12px] bg-[var(--error)]/10 p-3 text-xs text-[var(--error)]">
            {editStaffError}
          </div>
        )}
        {editingStaff && (
          <form onSubmit={handleUpdateStaff} className="space-y-4">
            <div className="rounded-[12px] bg-[var(--bg)] p-3 text-xs">
              <p className="font-semibold text-[var(--text-primary)]">
                {editingStaff.user.fullName}
              </p>
              <p className="text-[var(--text-secondary)]">
                {editingStaff.user.email ?? editingStaff.user.phone}
              </p>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">
                {t('الدور', 'Role')}
              </label>
              <select
                value={editStaffRole}
                onChange={(e) => setEditStaffRole(e.target.value as TenantRole)}
                className="h-11 w-full rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-3 text-sm"
              >
                <option value="CASHIER">CASHIER</option>
                <option value="MANAGER">MANAGER</option>
                <option value="OWNER">OWNER</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">
                {t('الفرع المخصص', 'Assigned Branch')}
              </label>
              <select
                value={editStaffBranchId}
                onChange={(e) => setEditStaffBranchId(e.target.value)}
                className="h-11 w-full rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-3 text-sm"
              >
                <option value="">{t('كل الفروع', 'All Branches')}</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">
                {t('الحالة', 'Status')}
              </label>
              <select
                value={editStaffStatus}
                onChange={(e) => setEditStaffStatus(e.target.value)}
                className="h-11 w-full rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-3 text-sm"
              >
                <option value="ACTIVE">ACTIVE</option>
                <option value="SUSPENDED">SUSPENDED</option>
              </select>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setEditingStaff(null)}
              >
                {t('إلغاء', 'Cancel')}
              </Button>
              <Button type="submit" loading={editStaffSaving}>
                {t('حفظ التغييرات', 'Save Changes')}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
