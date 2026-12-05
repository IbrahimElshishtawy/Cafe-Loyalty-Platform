'use client';

import React from 'react';
import { Lock, Shield, Store, User, UserCheck, Users } from 'lucide-react';
import type { EffectiveRole } from '@/lib/permissions';
import { useAppPreferences } from '@/providers/app-provider';

const ROLE_STYLES: Record<EffectiveRole, string> = {
  SUPER_ADMIN:
    'bg-[var(--primary)]/14 text-[var(--primary)] border-[var(--primary)]/30',
  OWNER:
    'bg-[var(--accent)]/20 text-[var(--primary)] border-[var(--accent)]/45',
  MANAGER:
    'bg-[var(--success)]/12 text-[var(--success)] border-[var(--success)]/30',
  BRANCH_MANAGER:
    'bg-[var(--warning)]/15 text-[var(--warning)] border-[var(--warning)]/35',
  CASHIER:
    'bg-[var(--surface-muted)] text-[var(--text-primary)] border-[var(--border)]',
  USER: 'bg-[var(--surface-muted)] text-[var(--text-secondary)] border-[var(--border)]',
};

const ROLE_LABELS: Record<EffectiveRole, { ar: string; en: string }> = {
  SUPER_ADMIN: { ar: 'مدير المنصة', en: 'Platform Admin' },
  OWNER: { ar: 'مالك الكافيه', en: 'Owner' },
  MANAGER: { ar: 'مدير عام', en: 'Manager' },
  BRANCH_MANAGER: { ar: 'مدير فرع', en: 'Branch Manager' },
  CASHIER: { ar: 'كاشير', en: 'Cashier' },
  USER: { ar: 'عميل', en: 'Customer' },
};

const ROLE_ICONS: Record<EffectiveRole, React.ComponentType<{ className?: string }>> = {
  SUPER_ADMIN: Shield,
  OWNER: Store,
  MANAGER: Users,
  BRANCH_MANAGER: Lock,
  CASHIER: UserCheck,
  USER: User,
};

export function RoleBadge({
  role,
  className = '',
}: {
  role: EffectiveRole;
  className?: string;
}) {
  const { t } = useAppPreferences();
  const Icon = ROLE_ICONS[role] ?? User;
  const label = ROLE_LABELS[role] ?? ROLE_LABELS.USER;

  return (
    <span
      data-role={role}
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${ROLE_STYLES[role]} ${className}`}
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{t(label.ar, label.en)}</span>
    </span>
  );
}
