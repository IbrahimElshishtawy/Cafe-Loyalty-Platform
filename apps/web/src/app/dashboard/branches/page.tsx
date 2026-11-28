'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { MapPin, Plus, Store, UserPlus } from 'lucide-react';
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

  const [branchModalOpen, setBranchModalOpen] = useState(false);
  const [branchName, setBranchName] = useState('');
  const [branchAddress, setBranchAddress] = useState('');
  const [geofenceRadius, setGeofenceRadius] = useState('200');
  const [branchError, setBranchError] = useState<string | null>(null);
  const [branchSaving, setBranchSaving] = useState(false);

  const [staffModalOpen, setStaffModalOpen] = useState(false);
  const [staffIdentifier, setStaffIdentifier] = useState('');
  const [staffRole, setStaffRole] = useState<TenantRole>('CASHIER');
  const [staffBranchId, setStaffBranchId] = useState('');
  const [staffError, setStaffError] = useState<string | null>(null);
  const [staffSaving, setStaffSaving] = useState(false);

  const canManage =
    activeTenant?.role === 'OWNER' || activeTenant?.role === 'MANAGER';

  const loadData = useCallback(async () => {
    if (!activeCafe || !activeTenantId) return;
    setLoading(true);
    try {
      const [bRes, sRes] = await Promise.all([
        apiRequest<PaginatedResponse<BranchItem>>(
          `/cafes/${activeCafe.id}/branches?limit=50`,
        ),
        canManage
          ? apiRequest<PaginatedResponse<TenantMemberItem>>(
              `/tenants/${activeTenantId}/members?limit=50`,
            ).catch(() => ({
              data: [],
              meta: { total: 0, page: 1, limit: 50, totalPages: 0 },
            }))
          : Promise.resolve({
              data: [],
              meta: { total: 0, page: 1, limit: 50, totalPages: 0 },
            }),
      ]);
      setBranches(bRes.data);
      setStaff(sRes.data);
      if (bRes.data[0] && !staffBranchId) {
        setStaffBranchId(bRes.data[0].id);
      }
    } finally {
      setLoading(false);
    }
  }, [activeCafe, activeTenantId, canManage, staffBranchId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCafe) return;
    setBranchError(null);
    setBranchSaving(true);
    try {
      await apiRequest(`/cafes/${activeCafe.id}/branches`, {
        method: 'POST',
        body: {
          name: branchName,
          address: branchAddress || undefined,
          geofenceRadius: Number(geofenceRadius) || 200,
        },
      });
      setBranchModalOpen(false);
      setBranchName('');
      setBranchAddress('');
      await loadData();
    } catch (err) {
      setBranchError(
        err instanceof Error ? err.message : 'Failed to create branch',
      );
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
      await apiRequest(`/tenants/${activeTenantId}/members`, {
        method: 'POST',
        body: {
          identifier: staffIdentifier,
          role: staffRole,
          branchId: staffBranchId || undefined,
        },
      });
      setStaffModalOpen(false);
      setStaffIdentifier('');
      await loadData();
    } catch (err) {
      setStaffError(err instanceof Error ? err.message : 'Failed to add staff');
    } finally {
      setStaffSaving(false);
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
              <Button size="sm" onClick={() => setBranchModalOpen(true)}>
                <Plus className="h-4 w-4" />
                <span>{t('إضافة فرع', 'Add Branch')}</span>
              </Button>
            </>
          )
        }
      />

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
                    <p className="mt-3 text-xs text-[var(--text-secondary)]">
                      {t('نطاق Geofence:', 'Geofence Radius:')} {b.geofenceRadius}m
                    </p>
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
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}

      {/* Add Branch Modal */}
      <Modal
        open={branchModalOpen}
        onClose={() => setBranchModalOpen(false)}
        title={t('إضافة فرع جديد', 'Add New Branch')}
      >
        {branchError && (
          <div className="mb-3 rounded-[12px] bg-[var(--error)]/10 p-3 text-xs text-[var(--error)]">
            {branchError}
          </div>
        )}
        <form onSubmit={handleCreateBranch} className="space-y-4">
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
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setBranchModalOpen(false)}
            >
              {t('إلغاء', 'Cancel')}
            </Button>
            <Button type="submit" loading={branchSaving}>
              {t('إنشاء الفرع', 'Create Branch')}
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
              <option value="OWNER">OWNER</option>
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
    </div>
  );
}
