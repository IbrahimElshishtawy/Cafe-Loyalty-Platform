'use client';

import React from 'react';
import { RoleGuard } from '@/components/auth/role-guard';
import { CafeManagementPage } from '@/components/cafes/cafe-management-page';

export default function DashboardCafesPage() {
  return (
    <RoleGuard
      allowedTenantRoles={['OWNER', 'MANAGER']}
      allowSuperAdmin
      enforcePathRules
    >
      <CafeManagementPage />
    </RoleGuard>
  );
}
