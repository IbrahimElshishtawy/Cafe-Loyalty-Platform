'use client';

import React from 'react';
import { RoleGuard } from '@/components/auth/role-guard';
import { OwnerOverviewDashboard } from '@/components/dashboard/owner-overview-dashboard';
import { Permission } from '@/lib/permissions';

export default function DashboardOverviewPage() {
  return (
    <RoleGuard
      allowedTenantRoles={['OWNER']}
      requiredPermissions={[Permission.OWNER_DASHBOARD_READ]}
      allowSuperAdmin
      enforcePathRules
    >
      <OwnerOverviewDashboard />
    </RoleGuard>
  );
}
