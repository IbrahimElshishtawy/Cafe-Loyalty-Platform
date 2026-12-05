'use client';

import React from 'react';
import { RoleGuard } from '@/components/auth/role-guard';
import { AppShell } from '@/components/layout/app-shell';

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <RoleGuard
      allowedTenantRoles={['OWNER', 'MANAGER', 'CASHIER']}
      allowSuperAdmin
      enforcePathRules
    >
      <AppShell>{children}</AppShell>
    </RoleGuard>
  );
}
