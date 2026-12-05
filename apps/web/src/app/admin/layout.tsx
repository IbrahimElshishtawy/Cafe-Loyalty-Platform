'use client';

import React from 'react';
import { RoleGuard } from '@/components/auth/role-guard';
import { AdminShell } from '@/components/layout/admin-shell';
import { Permission } from '@/lib/permissions';

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <RoleGuard
      allowedPlatformRoles={['SUPER_ADMIN']}
      requiredPermissions={[Permission.PLATFORM_TENANTS_READ]}
      unauthorizedRedirect="/unauthorized"
    >
      <AdminShell>{children}</AdminShell>
    </RoleGuard>
  );
}
