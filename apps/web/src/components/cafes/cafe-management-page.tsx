'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Building2,
  Coffee,
  Edit3,
  Eye,
  Lock,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { PaginationControls } from '@/components/ui/pagination';
import {
  Button,
  EmptyState,
  PageHeader,
  StatusBadge,
} from '@/components/ui/primitives';
import { useToast } from '@/components/ui/toast';
import { CafeDetailDrawer } from '@/components/cafes/cafe-detail-drawer';
import { CreateCafeModal } from '@/components/cafes/create-cafe-modal';
import { EditCafeModal } from '@/components/cafes/edit-cafe-modal';
import { useApiQuery } from '@/hooks/use-api-query';
import { formatLoyaltyRuleSummary } from '@/lib/cafe-validation';
import { formatIntegerCount, formatTimestamp } from '@/lib/format-utils';
import { useAppPreferences } from '@/providers/app-provider';
import { useAuth } from '@/providers/auth-provider';
import { buildCafesListPath } from '@/services/dashboard-api';
import type { CafeItem, PaginatedResponse } from '@/types/api';

const PAGE_LIMIT = 20;

export function CafeManagementPage() {
  const { locale, t } = useAppPreferences();
  const { pushToast } = useToast();
  const {
    activeTenantId,
    activeCafe,
    isPlatformAdmin,
    isOwner,
    isTenantWideManager,
    isBranchLocked,
    refreshCafes,
  } = useAuth();

  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingCafe, setEditingCafe] = useState<CafeItem | null>(null);
  const [detailCafeId, setDetailCafeId] = useState<string | null>(null);

  // Reset pagination & close open overlays whenever the active tenant changes.
  useEffect(() => {
    setPage(1);
    setCreateOpen(false);
    setEditingCafe(null);
    setDetailCafeId(null);
  }, [activeTenantId]);

  // Role capabilities strictly aligned with backend CafesController & CafesService:
  // - POST /cafes -> OWNER / SUPER_ADMIN only
  // - PATCH /cafes/:cafeId -> OWNER / SUPER_ADMIN (metadata + status) or tenant-wide MANAGER (metadata)
  // - Branch-locked MANAGER -> read-only for their assigned branch's cafe
  const canCreate = isOwner || isPlatformAdmin;
  const canEditMetadata = isOwner || isPlatformAdmin || isTenantWideManager;
  const canChangeStatus = isOwner || isPlatformAdmin;

  const queryPath = useMemo(
    () => buildCafesListPath({ page, limit: PAGE_LIMIT }),
    [page],
  );

  const { data, loading, error, refetch } = useApiQuery<PaginatedResponse<CafeItem>>(
    queryPath,
    {
      enabled: Boolean(activeTenantId),
      tenantId: activeTenantId,
    },
  );

  const refreshAfterMutation = async () => {
    const [, refreshResult] = await Promise.allSettled([
      refetch(),
      refreshCafes({ throwOnError: true }),
    ]);

    if (refreshResult.status === 'rejected') {
      pushToast({
        variant: 'warning',
        title: t('تعذر تحديث سياق الكافيهات', 'Cafe context refresh failed'),
        description: t(
          'تم حفظ التغيير بنجاح، لكن قد تكون قائمة الكافيهات النشطة غير محدثة. يرجى تحديث الصفحة.',
          'Your change was saved, but the active cafe context may be stale. Please refresh.',
        ),
      });
    }
  };

  const handleCreated = async (created: CafeItem) => {
    pushToast({
      variant: 'success',
      title: t('تم إنشاء الكافيه بنجاح', 'Cafe created successfully'),
      description: created.name,
    });
    await refreshAfterMutation();
  };

  const handleUpdated = async (updated: CafeItem) => {
    pushToast({
      variant: 'success',
      title: t('تم تحديث بيانات الكافيه', 'Cafe updated successfully'),
      description: updated.name,
    });
    await refreshAfterMutation();
  };

  if (!activeTenantId) {
    return (
      <div className="mx-auto max-w-4xl">
        <PageHeader
          title={t('إدارة الكافيهات', 'Cafe Management')}
          subtitle={t(
            'عرض وإدارة الكافيهات التابعة للمؤسسة النشطة.',
            'View and manage cafes under the active organization.',
          )}
        />
        <EmptyState
          icon={<Building2 className="h-6 w-6" />}
          title={t('لا توجد مؤسسة محددة', 'No Active Organization Selected')}
          description={t(
            'اختر مؤسسة نشطة لعرض وإدارة الكافيهات الخاصة بها.',
            'Select an active organization to view and manage its cafes.',
          )}
          action={
            isPlatformAdmin ? (
              <Link
                href="/admin/tenants"
                className="inline-flex h-11 items-center justify-center rounded-[12px] bg-[var(--primary)] px-4 text-sm font-medium text-[var(--primary-fg)] hover:opacity-92"
              >
                {t('الانتقال إلى المؤسسات', 'Go to Tenants')}
              </Link>
            ) : undefined
          }
        />
      </div>
    );
  }

  const cafes = data?.data ?? [];
  const meta = data?.meta;

  const columns: DataTableColumn<CafeItem>[] = [
    {
      key: 'name',
      header: t('الكافيه', 'Cafe'),
      render: (cafe) => (
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-[var(--text-primary)]">
              {cafe.name}
            </span>
            {activeCafe?.id === cafe.id && (
              <span className="inline-flex items-center rounded-full border border-[var(--primary)]/30 bg-[var(--primary)]/10 px-2 py-0.5 text-[10px] font-semibold text-[var(--primary)]">
                {t('نشط حالياً', 'Active Context')}
              </span>
            )}
          </div>
          {cafe.description && (
            <p className="mt-0.5 line-clamp-1 max-w-xs text-xs text-[var(--text-secondary)]">
              {cafe.description}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'publicCode',
      header: t('الرمز العام', 'Public Code'),
      render: (cafe) =>
        cafe.publicCode ? (
          <span className="font-mono text-xs text-[var(--text-secondary)]">
            {cafe.publicCode}
          </span>
        ) : (
          <span className="text-xs text-[var(--text-secondary)]">—</span>
        ),
    },
    {
      key: 'status',
      header: t('الحالة', 'Status'),
      render: (cafe) => <StatusBadge status={cafe.status} />,
    },
    {
      key: 'branches',
      header: t('الفروع', 'Branches'),
      align: 'center',
      render: (cafe) => {
        const count =
          typeof cafe._count?.branches === 'number'
            ? cafe._count.branches
            : Array.isArray(cafe.branches)
              ? cafe.branches.length
              : null;
        return count !== null ? (
          <span className="font-medium text-[var(--text-primary)]">
            {formatIntegerCount(count, locale)}
          </span>
        ) : (
          <span className="text-xs text-[var(--text-secondary)]">—</span>
        );
      },
    },
    {
      key: 'loyaltyRule',
      header: t('قاعدة الولاء', 'Loyalty Rule'),
      render: (cafe) => {
        const summary = formatLoyaltyRuleSummary(cafe.loyaltyRule, locale);
        return summary ? (
          <span className="text-xs text-[var(--text-secondary)]">{summary}</span>
        ) : (
          <span className="text-xs text-[var(--text-secondary)]">—</span>
        );
      },
    },
    {
      key: 'timestamps',
      header: t('التواريخ', 'Timestamps'),
      hideOnMobile: true,
      render: (cafe) => {
        const created = formatTimestamp(cafe.createdAt, locale);
        const updated = formatTimestamp(cafe.updatedAt, locale);
        if (!created && !updated) {
          return <span className="text-xs text-[var(--text-secondary)]">—</span>;
        }
        return (
          <div className="space-y-0.5 text-xs text-[var(--text-secondary)]">
            {created && (
              <p>
                <span className="font-medium">{t('إنشاء:', 'Created:')}</span>{' '}
                {created}
              </p>
            )}
            {updated && (
              <p>
                <span className="font-medium">{t('تحديث:', 'Updated:')}</span>{' '}
                {updated}
              </p>
            )}
          </div>
        );
      },
    },
    {
      key: 'actions',
      header: t('الإجراءات', 'Actions'),
      align: 'end',
      render: (cafe) => (
        <div
          className="inline-flex items-center justify-end gap-1.5"
          onClick={(e) => e.stopPropagation()}
        >
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setDetailCafeId(cafe.id)}
            aria-label={t(`عرض تفاصيل ${cafe.name}`, `View details for ${cafe.name}`)}
          >
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t('التفاصيل', 'Details')}</span>
          </Button>
          {canEditMetadata && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setEditingCafe(cafe)}
              aria-label={t(`تعديل ${cafe.name}`, `Edit ${cafe.name}`)}
            >
              <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t('تعديل', 'Edit')}</span>
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-5" data-testid="cafe-management-page">
      <PageHeader
        title={t('إدارة الكافيهات', 'Cafe Management')}
        subtitle={
          isBranchLocked
            ? t(
                'عرض الكافيه المصرح به ضمن نطاق الفرع المعين لك (للقراءة فقط).',
                'Viewing the cafe authorized for your assigned branch (read-only).',
              )
            : isTenantWideManager
              ? t(
                  'عرض وتحديث البيانات الأساسية للكافيهات المصرح بها ضمن المؤسسة.',
                  'View and update basic cafe details across your organization.',
                )
              : t(
                  'إنشاء وإدارة الكافيهات وحالتها التشغيلية وقواعد الولاء الأساسية.',
                  'Create and manage cafes, operational status, and base loyalty rules.',
                )
        }
        action={
          <>
            <Button
              type="button"
              variant="secondary"
              size="md"
              onClick={() => void refetch()}
              disabled={loading}
              aria-label={t('تحديث قائمة الكافيهات', 'Refresh cafe list')}
            >
              <RefreshCw
                className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{t('تحديث', 'Refresh')}</span>
            </Button>
            {canCreate && (
              <Button
                type="button"
                variant="primary"
                size="md"
                onClick={() => setCreateOpen(true)}
                data-testid="create-cafe-button"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>{t('إضافة كافيه', 'Create Cafe')}</span>
              </Button>
            )}
          </>
        }
      />

      {isBranchLocked && (
        <div
          role="status"
          data-testid="branch-locked-notice"
          className="flex items-start gap-2.5 rounded-[16px] border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-xs text-[var(--text-secondary)]"
        >
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[var(--primary)]" aria-hidden="true" />
          <p>
            {t(
              'حسابك مقيد بفرع محدد؛ يمكنك عرض تفاصيل الكافيه المرتبط بفرعك فقط ولا يمكنك إنشاء أو تعديل الكافيهات.',
              'Your account is scoped to a specific branch. You can only view the cafe linked to your branch; creating or editing cafes is restricted.',
            )}
          </p>
        </div>
      )}

      <DataTable
        columns={columns}
        data={cafes}
        rowKey={(row) => row.id}
        loading={loading}
        error={error}
        onRetry={() => void refetch()}
        onRowClick={(cafe) => setDetailCafeId(cafe.id)}
        emptyTitle={t('لا توجد كافيهات بعد', 'No cafes yet')}
        emptyDescription={
          canCreate
            ? t(
                'ابدأ بإنشاء أول كافيه للمؤسسة لإعداد الفروع وبرامج الولاء.',
                'Create your first cafe to start configuring branches and loyalty programs.',
              )
            : t(
                'لا توجد كافيهات مصرح لك بعرضها حالياً.',
                'There are no authorized cafes available for your account.',
              )
        }
        emptyAction={
          canCreate ? (
            <Button type="button" onClick={() => setCreateOpen(true)}>
              <Coffee className="h-4 w-4" aria-hidden="true" />
              <span>{t('إنشاء أول كافيه', 'Create First Cafe')}</span>
            </Button>
          ) : undefined
        }
      />

      {meta && meta.total > 0 && (
        <PaginationControls
          page={meta.page}
          totalPages={meta.totalPages}
          total={meta.total}
          limit={meta.limit}
          loading={loading}
          onPageChange={setPage}
        />
      )}

      {canCreate && (
        <CreateCafeModal
          open={createOpen}
          tenantId={activeTenantId}
          onClose={() => setCreateOpen(false)}
          onCreated={handleCreated}
        />
      )}

      {canEditMetadata && (
        <EditCafeModal
          open={Boolean(editingCafe)}
          cafe={editingCafe}
          tenantId={activeTenantId}
          allowStatusChange={canChangeStatus}
          onClose={() => setEditingCafe(null)}
          onUpdated={handleUpdated}
        />
      )}

      <CafeDetailDrawer
        open={Boolean(detailCafeId)}
        cafeId={detailCafeId}
        tenantId={activeTenantId}
        canEdit={canEditMetadata}
        onClose={() => setDetailCafeId(null)}
        onEdit={(cafe) => setEditingCafe(cafe)}
      />
    </div>
  );
}
