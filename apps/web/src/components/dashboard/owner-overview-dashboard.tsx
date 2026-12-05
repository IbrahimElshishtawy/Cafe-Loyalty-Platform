'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Building2, Coffee, QrCode, Receipt } from 'lucide-react';
import { OwnerOverviewKpis } from '@/components/dashboard/owner-overview-kpis';
import { OwnerOverviewScopeBar } from '@/components/dashboard/owner-overview-scope-bar';
import { OwnerRecentActivity } from '@/components/dashboard/owner-recent-activity';
import { OwnerRecentPurchases } from '@/components/dashboard/owner-recent-purchases';
import {
  Button,
  EmptyState,
  ErrorBanner,
  LoadingSkeleton,
  PageHeader,
} from '@/components/ui/primitives';
import { useApiQuery } from '@/hooks/use-api-query';
import { useAppPreferences } from '@/providers/app-provider';
import { useAuth } from '@/providers/auth-provider';
import { buildOwnerOverviewPath } from '@/services/dashboard-api';
import type { OwnerOverviewResponse } from '@/types/dashboard';

export interface OwnerOverviewDashboardProps {
  /** Optional initial cafe scope (primarily for controlled/test usage; defaults to All Cafes). */
  initialCafeId?: string | null;
}

export function OwnerOverviewDashboard({
  initialCafeId = null,
}: OwnerOverviewDashboardProps = {}) {
  const { t } = useAppPreferences();
  const {
    activeTenantId,
    activeTenant,
    cafes,
    isPlatformAdmin,
    setActiveBranchId,
  } = useAuth();

  const [selectedCafeId, setSelectedCafeId] = useState<string | null>(
    initialCafeId,
  );

  // Reset selected cafe scope whenever the active tenant changes to prevent cross-tenant leakage.
  useEffect(() => {
    setSelectedCafeId(initialCafeId);
  }, [activeTenantId, initialCafeId]);

  const handleSelectCafe = useCallback(
    (nextCafeId: string | null) => {
      setSelectedCafeId(nextCafeId);
      // Reset dependent branch filter whenever cafe scope changes.
      setActiveBranchId(null);
    },
    [setActiveBranchId],
  );

  const { overviewPath, scopeValidationError } = useMemo(() => {
    try {
      const path = buildOwnerOverviewPath({ cafeId: selectedCafeId });
      return { overviewPath: path, scopeValidationError: null as string | null };
    } catch {
      return {
        overviewPath: null,
        scopeValidationError: t(
          'معرف الكافيه المحدد غير صالح. يرجى اختيار كافيه صحيح أو عرض جميع الكافيهات.',
          'The selected cafe identifier is invalid. Please select a valid cafe or switch to All Cafes.',
        ),
      };
    }
  }, [selectedCafeId, t]);

  const queryEnabled =
    Boolean(activeTenantId) &&
    Boolean(overviewPath) &&
    !scopeValidationError;

  const { data, loading, error, refetch } = useApiQuery<OwnerOverviewResponse>(
    overviewPath,
    {
      enabled: queryEnabled,
      tenantId: activeTenantId,
    },
  );

  const activeCafeName = useMemo(() => {
    if (!selectedCafeId) return null;
    return cafes.find((c) => c.id === selectedCafeId)?.name ?? null;
  }, [cafes, selectedCafeId]);

  if (isPlatformAdmin && !activeTenantId) {
    return (
      <div>
        <PageHeader
          title={t('نظرة عامة على الأعمال', 'Owner Overview')}
          subtitle={t(
            'اختر مؤسسة من لوحة المنصة لعرض ملخص الأداء الخاص بها.',
            'Select an organization from Platform Admin to inspect its overview.',
          )}
        />
        <EmptyState
          icon={<Building2 className="h-6 w-6" aria-hidden="true" />}
          title={t('لم يتم اختيار مؤسسة بعد', 'No Organization Selected')}
          description={t(
            'يتطلب عرض لوحة المالك تحديد سياق مؤسسة نشطة أولاً.',
            'Viewing the Owner Dashboard requires an active tenant context.',
          )}
          action={
            <Link href="/admin/tenants">
              <Button>{t('الانتقال إلى المؤسسات', 'Go to Tenants')}</Button>
            </Link>
          }
        />
      </div>
    );
  }

  const subtitle = activeCafeName
    ? t(
        `ملخص مؤشرات الأداء والنشاط لكافيه ${activeCafeName}`,
        `Performance metrics and recent activity for ${activeCafeName}`,
      )
    : activeTenant?.tenant.name
      ? t(
          `ملخص شامل لجميع كافيهات ${activeTenant.tenant.name}`,
          `Tenant-wide overview across all cafes in ${activeTenant.tenant.name}`,
        )
      : t(
          'ملخص شامل للكافيهات والفروع وبرامج الولاء والنشاط الأخير',
          'Overview of your cafes, branches, loyalty programs, and recent activity',
        );

  const isTenantEmpty =
    !loading &&
    !error &&
    !scopeValidationError &&
    data !== null &&
    selectedCafeId === null &&
    data.metrics.totalCafes === 0 &&
    data.recentPurchases.length === 0 &&
    data.recentActivity.length === 0;

  return (
    <div data-testid="owner-overview-page">
      <PageHeader
        title={t('نظرة عامة على الأعمال', 'Owner Overview')}
        subtitle={subtitle}
        action={
          <>
            <Link href="/dashboard/qr">
              <Button variant="secondary" size="sm">
                <QrCode className="h-4 w-4" aria-hidden="true" />
                <span>{t('رمز QR الفرع', 'Branch QR')}</span>
              </Button>
            </Link>
            <Link href="/dashboard/purchases">
              <Button size="sm">
                <Receipt className="h-4 w-4" aria-hidden="true" />
                <span>{t('تسجيل عملية شراء', 'Record Purchase')}</span>
              </Button>
            </Link>
          </>
        }
      />

      <OwnerOverviewScopeBar
        cafes={cafes}
        selectedCafeId={selectedCafeId}
        onSelectCafe={handleSelectCafe}
        onRefresh={() => {
          void refetch();
        }}
        loading={loading}
        disabled={!activeTenantId}
      />

      {scopeValidationError && (
        <ErrorBanner
          message={scopeValidationError}
          onRetry={() => handleSelectCafe(null)}
          retryLabel={t('عرض جميع الكافيهات', 'Reset to All Cafes')}
        />
      )}

      {!scopeValidationError && error && (
        <ErrorBanner
          message={error}
          onRetry={() => {
            void refetch();
          }}
          retryLabel={t('إعادة المحاولة', 'Retry')}
        />
      )}

      {loading && !scopeValidationError && (
        <div data-testid="owner-overview-loading" aria-busy="true">
          <LoadingSkeleton rows={5} />
        </div>
      )}

      {isTenantEmpty && (
        <EmptyState
          icon={<Coffee className="h-6 w-6" aria-hidden="true" />}
          title={t('لا توجد كافيهات مسجلة بعد', 'No Cafes Configured Yet')}
          description={t(
            'أنشئ الكافيه الأول والفروع الخاصة بك لبدء استقبال العملاء ومتابعة مؤشرات الولاء.',
            'Create your first cafe and branch to start onboarding customers and tracking loyalty activity.',
          )}
          action={
            <Link href="/dashboard/branches">
              <Button>
                {t('إدارة الفروع والكافيهات', 'Manage Branches & Cafes')}
              </Button>
            </Link>
          }
        />
      )}

      {!loading && !scopeValidationError && data && !isTenantEmpty && (
        <div className="space-y-6">
          <OwnerOverviewKpis metrics={data.metrics} />

          <div className="grid gap-6 lg:grid-cols-2">
            <OwnerRecentPurchases items={data.recentPurchases} />
            <OwnerRecentActivity items={data.recentActivity} />
          </div>
        </div>
      )}
    </div>
  );
}
