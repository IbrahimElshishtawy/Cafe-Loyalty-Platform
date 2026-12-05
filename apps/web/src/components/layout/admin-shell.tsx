'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Globe, LogOut, Menu, Moon, Shield, Sun, X } from 'lucide-react';
import { RoleBadge } from '@/components/ui/role-badge';
import { ADMIN_NAV_ITEMS, filterNavByPermissions } from '@/config/navigation';
import { useAppPreferences } from '@/providers/app-provider';
import { useAuth } from '@/providers/auth-provider';

export function AdminShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { locale, theme, toggleLocale, toggleTheme, t } = useAppPreferences();
  const { user, activeTenantId, clearTenantContext, logout } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Guarantee Platform Admin views never inherit a stale tenant context / X-Tenant-Id.
  useEffect(() => {
    if (activeTenantId !== null) {
      clearTenantContext();
    }
  }, [activeTenantId, clearTenantContext]);

  const navItems = useMemo(
    () => filterNavByPermissions(ADMIN_NAV_ITEMS, user, null),
    [user],
  );

  const handleLogout = async () => {
    await logout();
    router.replace('/login');
  };

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between p-4">
      <div>
        <Link
          href="/admin"
          className="mb-6 flex items-center gap-3 px-2 py-1"
        >
          <div className="flex h-10 w-10 items-center justify-center rounded-[12px] bg-[var(--primary)] text-[var(--primary-fg)]">
            <Shield className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-[var(--text-primary)]">
              Cafe Loyalty
            </p>
            <p className="truncate text-xs text-[var(--text-secondary)]">
              {t('إدارة المنصة', 'Platform Admin')}
            </p>
          </div>
        </Link>

        <nav className="space-y-1" aria-label={t('تنقل إدارة المنصة', 'Platform Admin Navigation')}>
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
          <RoleBadge role="SUPER_ADMIN" />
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
      <aside className="no-print hidden w-[260px] shrink-0 border-e border-[var(--border)] bg-[var(--surface)] lg:block">
        <div className="sticky top-0 h-screen overflow-y-auto">
          {sidebarContent}
        </div>
      </aside>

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

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-[var(--border)] bg-[var(--surface)]/90 px-4 backdrop-blur-md sm:px-6">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileMenuOpen(true)}
              aria-label={t('فتح القائمة', 'Open menu')}
              className="flex h-10 w-10 items-center justify-center rounded-[10px] border border-[var(--border)] text-[var(--text-primary)] lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="hidden text-sm font-semibold text-[var(--text-primary)] sm:inline">
              {t('لوحة إدارة المنصة', 'Platform Administration Console')}
            </span>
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
