'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Building2 } from 'lucide-react';
import { BranchPerformanceChart } from '@/components/analytics/branch-performance-chart';
import { CustomerGrowthChart } from '@/components/analytics/customer-growth-chart';
import { LoyaltyProgramPerformanceChart } from '@/components/analytics/loyalty-program-performance-chart';
import {
  OwnerAnalyticsFilters,
  type VerifiedBranchOption,
} from '@/components/analytics/owner-analytics-filters';
import { OwnerAnalyticsSummary } from '@/components/analytics/owner-analytics-summary';
import { PointsTrendsChart } from '@/components/analytics/points-trends-chart';
import { PurchaseTrendsChart } from '@/components/analytics/purchase-trends-chart';
import { RedemptionTrendsChart } from '@/components/analytics/redemption-trends-chart';
import {
  type DateRangePeriod,
  type DateRangeValue,
  getBrowserTimezone,
  isValidTimezone,
  validateDateRange,
} from '@/components/ui/date-range-filter';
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
import { buildOwnerAnalyticsPath } from '@/services/dashboard-api';
import type { OwnerAnalyticsResponse } from '@/types/dashboard';

export interface OwnerAnalyticsDashboardProps {
  initialPeriod?: DateRangePeriod;
  initialFrom?: string;
  initialTo?: string;
  initialTimezone?: string;
  initialCafeId?: string | null;
  initialBranchId?: string | null;
}

export function OwnerAnalyticsDashboard({
  initialPeriod = 'daily',
  initialFrom = '',
  initialTo = '',
  initialTimezone,
  initialCafeId = null,
  initialBranchId = null,
}: OwnerAnalyticsDashboardProps = {}) {
  const { t } = useAppPreferences();
  const {
    activeTenantId,
    activeTenant,
    cafes,
    isPlatformAdmin,
    setActiveBranchId,
  } = useAuth();

  const defaultTimezone = useMemo(
    () => initialTimezone ?? getBrowserTimezone(),
    [initialTimezone],
  );

  const [dateRange, setDateRange] = useState<DateRangeValue>(() => ({
    period: initialPeriod,
    from: initialFrom,
    to: initialTo,
    timezone: defaultTimezone,
  }));
  const [selectedCafeId, setSelectedCafeId] = useState<string | null>(
    initialCafeId,
  );
  const [selectedBranchId, setSelectedBranchId] = useState<string | null>(
    initialBranchId,
  );
  const [verifiedBranches, setVerifiedBranches] = useState<
    VerifiedBranchOption[]
  >([]);

  // Reset scope and verified branch options whenever the active tenant changes.
  useEffect(() => {
    setSelectedCafeId(initialCafeId);
    setSelectedBranchId(initialBranchId);
    setVerifiedBranches([]);
  }, [activeTenantId, initialCafeId, initialBranchId]);

  const handleSelectCafe = useCallback(
    (nextCafeId: string | null) => {
      setSelectedCafeId(nextCafeId);
      // Always reset branch selection and cached branches when cafe scope changes.
      setSelectedBranchId(null);
      setVerifiedBranches([]);
      setActiveBranchId(null);
    },
    [setActiveBranchId],
  );

  const handleSelectBranch = useCallback((nextBranchId: string | null) => {
    setSelectedBranchId(nextBranchId);
  }, []);

  const handleClearFilters = useCallback(() => {
    setDateRange({
      period: 'daily',
      from: '',
      to: '',
      timezone: defaultTimezone,
    });
    setSelectedCafeId(null);
    setSelectedBranchId(null);
    setVerifiedBranches([]);
    setActiveBranchId(null);
  }, [defaultTimezone, setActiveBranchId]);

  const dateValidation = useMemo(
    () => validateDateRange(dateRange),
    [dateRange],
  );

  const timezoneValid = useMemo(
    () => isValidTimezone(dateRange.timezone),
    [dateRange.timezone],
  );

  const { analyticsPath, validationError } = useMemo(() => {
    if (!dateValidation.valid) {
      return { analyticsPath: null, validationError: null as string | null };
    }

    if (!timezoneValid) {
      return {
        analyticsPath: null,
        validationError: t(
          'المنطقة الزمنية المحددة غير صالحة. يرجى اختيار منطقة زمنية صحيحة.',
          'The selected timezone is invalid. Please choose a valid IANA timezone.',
        ),
      };
    }

    try {
      const path = buildOwnerAnalyticsPath({
        period: dateRange.period,
        from: dateRange.period === 'custom' ? dateRange.from : undefined,
        to: dateRange.period === 'custom' ? dateRange.to : undefined,
        timezone: dateRange.timezone,
        cafeId: selectedCafeId,
        branchId: selectedBranchId,
      });
      return { analyticsPath: path, validationError: null as string | null };
    } catch {
      return {
        analyticsPath: null,
        validationError: t(
          'معرف الكافيه أو الفرع المحدد غير صالح. يرجى إعادة ضبط الفلاتر.',
          'The selected cafe or branch identifier is invalid. Please reset your filters.',
        ),
      };
    }
  }, [
    dateValidation.valid,
    timezoneValid,
    dateRange.period,
    dateRange.from,
    dateRange.to,
    dateRange.timezone,
    selectedCafeId,
    selectedBranchId,
    t,
  ]);

  const queryEnabled =
    Boolean(activeTenantId) &&
    Boolean(analyticsPath) &&
    dateValidation.valid &&
    timezoneValid &&
    !validationError;

  const { data, loading, error, refetch } =
    useApiQuery<OwnerAnalyticsResponse>(analyticsPath, {
      enabled: queryEnabled,
      tenantId: activeTenantId,
    });

  // Populate backend-verified branch options from unfiltered `branchPerformance` for the active scope.
  useEffect(() => {
    if (!data || !activeTenantId) return;
    if (data.scope?.tenantId !== activeTenantId) return;
    if (data.scope?.branchId !== null) return;
    if ((data.scope?.cafeId ?? null) !== selectedCafeId) return;

    const list = Array.isArray(data.branchPerformance)
      ? data.branchPerformance
          .filter(
            (b) =>
              Boolean(b.branchId) &&
              Boolean(b.branchName) &&
              (selectedCafeId === null || b.cafeId === selectedCafeId),
          )
          .map((b) => ({
            branchId: b.branchId,
            branchName: b.branchName,
            cafeId: b.cafeId,
            cafeName: b.cafeName,
          }))
      : [];

    setVerifiedBranches(list);
  }, [data, activeTenantId, selectedCafeId]);

  const hasActiveFilters =
    dateRange.period !== 'daily' ||
    dateRange.timezone !== defaultTimezone ||
    selectedCafeId !== null ||
    selectedBranchId !== null;

  if (isPlatformAdmin && !activeTenantId) {
    return (
      <div>
        <PageHeader
          title={t('تحليلات الأعمال', 'Owner Analytics')}
          subtitle={t(
            'اختر مؤسسة من لوحة المنصة لعرض التحليلات الخاصة بها.',
            'Select an organization from Platform Admin to view its analytics.',
          )}
        />
        <EmptyState
          icon={<Building2 className="h-6 w-6" aria-hidden="true" />}
          title={t('لم يتم اختيار مؤسسة بعد', 'No Organization Selected')}
          description={t(
            'يتطلب عرض تحليلات المالك تحديد سياق مؤسسة نشطة أولاً.',
            'Viewing Owner Analytics requires an active tenant context.',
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

  const purchaseTrends = Array.isArray(data?.purchaseTrends)
    ? data.purchaseTrends
    : [];
  const customerGrowth = Array.isArray(data?.customerGrowth)
    ? data.customerGrowth
    : [];
  const pointsTrends = Array.isArray(data?.pointsTrends)
    ? data.pointsTrends
    : [];
  const rewardRedemptionTrends = Array.isArray(data?.rewardRedemptionTrends)
    ? data.rewardRedemptionTrends
    : [];
  const branchPerformance = Array.isArray(data?.branchPerformance)
    ? data.branchPerformance
    : [];
  const loyaltyProgramPerformance = Array.isArray(
    data?.loyaltyProgramPerformance,
  )
    ? data.loyaltyProgramPerformance
    : [];

  const subtitle = activeTenant?.tenant.name
    ? t(
        `تحليلات الأداء الزمني والفروع وبرامج الولاء لمؤسسة ${activeTenant.tenant.name}`,
        `Time-series trends, branch activity, and loyalty program analytics for ${activeTenant.tenant.name}`,
      )
    : t(
        'تحليلات المشتريات ونمو العملاء والنقاط واستبدالات المكافآت وأداء الفروع',
        'Purchase trends, customer growth, points activity, redemptions, and branch performance',
      );

  return (
    <div data-testid="owner-analytics-page">
      <PageHeader
        title={t('تحليلات الأعمال', 'Owner Analytics')}
        subtitle={subtitle}
      />

      <OwnerAnalyticsFilters
        dateRange={dateRange}
        onDateRangeChange={setDateRange}
        cafes={cafes}
        selectedCafeId={selectedCafeId}
        onSelectCafe={handleSelectCafe}
        branches={verifiedBranches}
        selectedBranchId={selectedBranchId}
        onSelectBranch={handleSelectBranch}
        resolvedRange={data?.range}
        hasActiveFilters={hasActiveFilters}
        onClearFilters={handleClearFilters}
        onRefresh={() => {
          void refetch();
        }}
        loading={loading}
        disabled={!activeTenantId}
      />

      {validationError && (
        <ErrorBanner
          message={validationError}
          onRetry={handleClearFilters}
          retryLabel={t('إعادة ضبط الفلاتر', 'Reset filters')}
        />
      )}

      {!validationError && error && (
        <ErrorBanner
          message={error}
          onRetry={() => {
            void refetch();
          }}
          retryLabel={t('إعادة المحاولة', 'Retry')}
        />
      )}

      {loading && !validationError && dateValidation.valid && (
        <div data-testid="owner-analytics-loading" aria-busy="true">
          <LoadingSkeleton rows={6} />
        </div>
      )}

      {!loading && !validationError && dateValidation.valid && data && (
        <div className="space-y-6">
          <OwnerAnalyticsSummary summary={data.summary} />

          <div className="grid gap-6 lg:grid-cols-2">
            <PurchaseTrendsChart
              data={purchaseTrends}
              granularity={data.range?.granularity}
            />
            <CustomerGrowthChart
              data={customerGrowth}
              granularity={data.range?.granularity}
            />
            <PointsTrendsChart
              data={pointsTrends}
              granularity={data.range?.granularity}
            />
            <RedemptionTrendsChart
              data={rewardRedemptionTrends}
              granularity={data.range?.granularity}
            />
          </div>

          <div className="grid gap-6 xl:grid-cols-2">
            <BranchPerformanceChart data={branchPerformance} />
            <LoyaltyProgramPerformanceChart data={loyaltyProgramPerformance} />
          </div>
        </div>
      )}
    </div>
  );
}
