'use client';

import React from 'react';
import { RoleGuard } from '@/components/auth/role-guard';
import { OwnerAnalyticsDashboard } from '@/components/analytics/owner-analytics-dashboard';
import { Permission } from '@/lib/permissions';

export default function DashboardAnalyticsPage() {
  return (
    <RoleGuard
      allowedTenantRoles={['OWNER']}
      requiredPermissions={[Permission.OWNER_ANALYTICS_READ]}
      allowSuperAdmin
      enforcePathRules
    >
      <OwnerAnalyticsDashboard />
    </RoleGuard>
  );
}
