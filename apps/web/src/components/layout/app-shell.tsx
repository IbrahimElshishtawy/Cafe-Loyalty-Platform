'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Coffee,
  Globe,
  Lock,
  LogOut,
  Menu,
  Moon,
  Shield,
  Sun,
  X,
} from 'lucide-react';
import { RoleBadge } from '@/components/ui/role-badge';
import { getDashboardNavForUser } from '@/config/navigation';
import { getDefaultRouteForUser } from '@/lib/permissions';
import { useAppPreferences } from '@/providers/app-provider';
import { useAuth } from '@/providers/auth-provider';

export function AppShell({
  children,
  allowAllCafesOption = false,
}: {
  children: React.ReactNode;
  allowAllCafesOption?: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { locale, theme, toggleLocale, toggleTheme, t } = useAppPreferences();
  const {
    user,
    activeMemberships,
    activeTenant,
    cafes,
    selectedCafeId,
    activeCafe,
    branches,
    activeBranchId,
    assignedBranchId,
    effectiveRole,
    isPlatformAdmin,
    isOwner,
    isBranchLocked,
    isTenantWideManager,
    isCashier,
    setActiveCafeId,
    setActiveTenantId,
    setActiveBranchId,
    logout,
  } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const navItems = useMemo(
    () => getDashboardNavForUser(user, activeTenant),
    [user, activeTenant],
  );

  const homeHref = getDefaultRouteForUser(user, activeTenant);

  const assignedBranchName = useMemo(() => {
    if (!assignedBranchId) return null;
    return branches.find((b) => b.id === assignedBranchId)?.name ?? null;
  }, [assignedBranchId, branches]);

  const handleLogout = async () => {
    await logout();
    router.replace('/login');
  };

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between p-4">
      <div>
        <Link
          href={homeHref}
          className="mb-6 flex items-center gap-3 px-2 py-1"
        >
          <div className="flex h-10 w-10 items-center justify-center rounded-[12px] bg-[var(--primary)] text-[var(--primary-fg)]">
            <Coffee className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-[var(--text-primary)]">
              Cafe Loyalty
            </p>
            <p className="truncate text-xs text-[var(--text-secondary)]">
              {activeTenant?.tenant.name ??
                (isCashier
                  ? t('نقطة البيع', 'POS Console')
                  : t('لوحة الكافيه', 'Cafe Console'))}
            </p>
          </div>
        </Link>

        {/* Platform Admin back-link when inspecting a tenant workspace */}
        {isPlatformAdmin && (
          <Link
            href="/admin"
            className="mb-4 flex items-center gap-2 rounded-[12px] border border-[var(--primary)]/25 bg-[var(--primary)]/8 px-3 py-2 text-xs font-semibold text-[var(--primary)] hover:bg-[var(--primary)]/14"
          >
            <Shield className="h-3.5 w-3.5 shrink-0" />
            <span>{t('العودة إلى لوحة المنصة', 'Back to Platform Admin')}</span>
          </Link>
        )}

        {/* Active Tenant Switcher — only active memberships (ACTIVE / TRIAL tenants) */}
        {!isPlatformAdmin && activeMemberships.length > 1 && (
          <div className="mb-4 rounded-[14px] border border-[var(--border)] bg-[var(--bg)] p-2.5">
            <label
              htmlFor="shell-tenant-select"
              className="mb-1 block text-[11px] font-semibold text-[var(--text-secondary)]"
            >
              {t('المؤسسة (Tenant)', 'Organization')}
            </label>
            <select
              id="shell-tenant-select"
              value={activeTenant?.tenantId ?? ''}
              onChange={(e) => setActiveTenantId(e.target.value)}
              className="w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            >
              {activeMemberships.map((tm) => (
                <option key={tm.tenantId} value={tm.tenantId}>
                  {tm.tenant.name} ({tm.role})
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Cafe Switcher — only cafes belonging to the selected tenant */}
        {!isPlatformAdmin && cafes.length > 0 && (
          <div className="mb-4 rounded-[14px] border border-[var(--border)] bg-[var(--bg)] p-2.5">
            <label
              htmlFor="shell-cafe-select"
              className="mb-1 block text-[11px] font-semibold text-[var(--text-secondary)]"
            >
              {t('الكافيه النشط', 'Active Cafe')}
            </label>
            <select
              id="shell-cafe-select"
              value={
                allowAllCafesOption && isOwner
                  ? (selectedCafeId ?? '')
                  : (activeCafe?.id ?? '')
              }
              onChange={(e) =>
                setActiveCafeId(e.target.value === '' ? null : e.target.value)
              }
              className="w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            >
              {allowAllCafesOption && isOwner && (
                <option value="">{t('جميع الكافيهات', 'All Cafes')}</option>
              )}
              {cafes.map((cafe) => (
                <option key={cafe.id} value={cafe.id}>
                  {cafe.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Branch-Locked Manager indicator (never renders a branch selector) */}
        {isBranchLocked && (
          <div
            data-testid="locked-branch-badge"
            className="mb-4 flex items-center gap-2 rounded-[12px] border border-[var(--warning)]/35 bg-[var(--warning)]/10 px-3 py-2 text-xs font-medium text-[var(--warning)]"
          >
            <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">
              {assignedBranchName
                ? t(`الفرع المخصص: ${assignedBranchName}`, `Branch: ${assignedBranchName}`)
                : t('مقيد بالفرع المخصص', 'Locked to Assigned Branch')}
            </span>
          </div>
        )}

        {/* Tenant-Wide Manager Branch Selector (only authorized branches) */}
        {isTenantWideManager && branches.length > 0 && (
          <div className="mb-4 rounded-[14px] border border-[var(--border)] bg-[var(--bg)] p-2.5">
            <label
              htmlFor="shell-branch-select"
              className="mb-1 block text-[11px] font-semibold text-[var(--text-secondary)]"
            >
              {t('الفرع', 'Branch')}
            </label>
            <select
              id="shell-branch-select"
              value={activeBranchId ?? ''}
              onChange={(e) =>
                setActiveBranchId(e.target.value === '' ? null : e.target.value)
              }
              className="w-full rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            >
              <option value="">{t('جميع الفروع', 'All Branches')}</option>
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <nav className="space-y-1" aria-label={t('التنقل الرئيسي', 'Main Navigation')}>
          {navItems.map((item) => {
            const active = item.exact
              ? pathname === item.href
              : pathname === item.href || pathname.startsWith(`${item.href}/`);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileMenuOpen(false)}
                className={`flex min-h-[44px] items-center gap-3 rounded-[12px] px-3 py-2.5 text-sm font-medium transition-colors ${
                  active
                    ? 'bg-[var(--primary)] text-[var(--primary-fg)] shadow-xs'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t(item.labelAr, item.labelEn)}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-[var(--border)] pt-4">
        <div className="mb-3 space-y-1.5 px-2">
          <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
            {user?.fullName}
          </p>
          <RoleBadge role={effectiveRole} />
          <p className="truncate text-xs text-[var(--text-secondary)]">
            {user?.email ?? user?.phone}
          </p>
        </div>
        <button
          onClick={handleLogout}
          className="flex min-h-[44px] w-full items-center gap-2.5 rounded-[12px] px-3 py-2 text-sm font-medium text-[var(--error)] hover:bg-[var(--error)]/10 focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
        >
          <LogOut className="h-4 w-4" aria-hidden="true" />
          <span>{t('تسجيل الخروج', 'Sign Out')}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[var(--bg)]">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden w-[260px] shrink-0 border-e border-[var(--border)] bg-[var(--surface)] lg:block">
        <div className="sticky top-0 h-screen overflow-y-auto">
          {sidebarContent}
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-50 flex bg-black/50 lg:hidden">
          <div className="relative h-full w-[270px] bg-[var(--surface)] shadow-xl">
            <button
              onClick={() => setMobileMenuOpen(false)}
              aria-label={t('إغلاق القائمة', 'Close navigation')}
              className="absolute end-3 top-3 flex h-9 w-9 items-center justify-center rounded-[10px] text-[var(--text-secondary)] hover:bg-[var(--surface-muted)]"
            >
              <X className="h-5 w-5" />
            </button>
            {sidebarContent}
          </div>
          <div
            className="flex-1"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Topbar */}
        <header className="no-print sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-[var(--border)] bg-[var(--surface)]/90 px-4 backdrop-blur-md sm:px-6">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileMenuOpen(true)}
              aria-label={t('فتح القائمة', 'Open menu')}
              className="flex h-10 w-10 items-center justify-center rounded-[10px] border border-[var(--border)] text-[var(--text-primary)] lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="hidden sm:block">
              <span className="text-sm font-semibold text-[var(--text-primary)]">
                {activeCafe?.name ?? t('مرحباً بك', 'Welcome')}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={toggleLocale}
              className="flex h-10 items-center gap-1.5 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-muted)]"
              title="Toggle Arabic / English"
            >
              <Globe className="h-4 w-4 text-[var(--accent)]" />
              <span>{locale === 'ar' ? 'EN' : 'عربي'}</span>
            </button>
            <button
              onClick={toggleTheme}
              aria-label={t('تبديل الوضع الليلي', 'Toggle dark mode')}
              className="flex h-10 w-10 items-center justify-center rounded-[10px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text-primary)] hover:bg-[var(--surface-muted)]"
            >
              {theme === 'light' ? (
                <Moon className="h-4 w-4" />
              ) : (
                <Sun className="h-4 w-4 text-[var(--accent)]" />
              )}
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-6 lg:p-8">
          {children}
        </main>
      </div>
    </div>
  );
}
