'use client';

import React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ArrowRight, LogOut, ShieldAlert, Wallet } from 'lucide-react';
import { Button } from '@/components/ui/primitives';
import { getDefaultRouteForUser } from '@/lib/permissions';
import { useAppPreferences } from '@/providers/app-provider';
import { useAuth } from '@/providers/auth-provider';

export default function UnauthorizedPage() {
  const router = useRouter();
  const { dir, t } = useAppPreferences();
  const { user, activeTenant, loading, logout } = useAuth();

  const defaultRoute = user ? getDefaultRouteForUser(user, activeTenant) : '/login';
  const hasStaffDestination =
    Boolean(user) && defaultRoute !== '/unauthorized' && defaultRoute !== '/login';

  const handleSignOut = async () => {
    await logout();
    router.replace('/login');
  };

  const BackArrow = dir === 'rtl' ? ArrowRight : ArrowLeft;

  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--bg)] p-4">
      <div className="w-full max-w-md rounded-[24px] border border-[var(--border)] bg-[var(--surface)] p-8 text-center shadow-sm">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-[16px] bg-[var(--warning)]/15 text-[var(--warning)]">
          <ShieldAlert className="h-7 w-7" />
        </div>

        <h1 className="text-xl font-bold text-[var(--text-primary)]">
          {t('غير مصرح بالوصول', 'Access Not Authorized')}
        </h1>

        <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
          {!loading && user && !hasStaffDestination
            ? t(
                'هذا الحساب لا يمتلك صلاحيات موظفين نشطة للوصول إلى لوحة التحكم. إذا كنت عميلاً، يمكنك استخدام محفظة الولاء الخاصة بك.',
                'This account does not have an active staff membership to access the management console. If you are a customer, please use the loyalty wallet experience.',
              )
            : t(
                'ليست لديك الصلاحية المطلوبة لعرض هذه الصفحة. يمكنك العودة إلى مساحتك المصرح بها أو تسجيل الدخول بحساب آخر.',
                'You do not have the required permission to view this page. You can return to your authorized workspace or sign in with another account.',
              )}
        </p>

        <div className="mt-6 flex flex-col gap-2.5">
          {hasStaffDestination && (
            <Link href={defaultRoute} className="w-full">
              <Button className="w-full">
                <BackArrow className="h-4 w-4" />
                <span>{t('العودة إلى لوحة التحكم', 'Go to My Dashboard')}</span>
              </Button>
            </Link>
          )}

          {!hasStaffDestination && (
            <Link href="/wallet" className="w-full">
              <Button variant="secondary" className="w-full">
                <Wallet className="h-4 w-4" />
                <span>{t('فتح محفظة الولاء', 'Open Loyalty Wallet')}</span>
              </Button>
            </Link>
          )}

          {user ? (
            <Button variant="ghost" onClick={handleSignOut} className="w-full text-[var(--error)]">
              <LogOut className="h-4 w-4" />
              <span>{t('تسجيل الخروج', 'Sign Out')}</span>
            </Button>
          ) : (
            <Link href="/login" className="w-full">
              <Button variant="primary" className="w-full">
                {t('تسجيل الدخول', 'Sign In')}
              </Button>
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
