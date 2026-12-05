'use client';

import React from 'react';
import { RoleGuard } from '@/components/auth/role-guard';
import { ManagerShell } from '@/components/layout/manager-shell';
import { Permission } from '@/lib/permissions';

export default function ManagerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <RoleGuard
      allowedTenantRoles={['OWNER', 'MANAGER']}
      requiredPermissions={[Permission.MANAGER_DASHBOARD_READ]}
      allowSuperAdmin
    >
      <ManagerShell>{children}</ManagerShell>
    </RoleGuard>
  );
}
