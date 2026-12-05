'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertCircle, Coffee } from 'lucide-react';
import { Button, LoadingSkeleton } from '@/components/ui/primitives';
import {
  getDefaultRouteForUser,
  isPathAuthorizedForUser,
  sanitizeRedirectPath,
} from '@/lib/permissions';
import { useAppPreferences } from '@/providers/app-provider';
import { useAuth } from '@/providers/auth-provider';
import { formatApiError } from '@/services/api';

function LoginPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { t } = useAppPreferences();
  const { user, activeTenant, loading, login } = useAuth();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const reason = searchParams.get('reason');
  const nextPath = sanitizeRedirectPath(searchParams.get('next'));

  const showDevDemoHint =
    process.env.NODE_ENV === 'development' &&
    process.env.NEXT_PUBLIC_SHOW_DEMO_CREDENTIALS === 'true';

  // Redirect already-authenticated users away from /login without looping
  useEffect(() => {
    if (loading || !user || submitting) return;
    const destination =
      nextPath && isPathAuthorizedForUser(nextPath, user, activeTenant)
        ? nextPath
        : getDefaultRouteForUser(user, activeTenant);
    router.replace(destination);
  }, [loading, user, activeTenant, submitting, nextPath, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const snapshot = await login(identifier, password);
      const destination =
        nextPath &&
        isPathAuthorizedForUser(nextPath, snapshot.user, snapshot.activeTenant)
          ? nextPath
          : getDefaultRouteForUser(snapshot.user, snapshot.activeTenant);
      router.replace(destination);
    } catch (err) {
      setError(formatApiError(err, t));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--bg)] p-4">
      <div className="w-full max-w-md rounded-[24px] border border-[var(--border)] bg-[var(--surface)] p-8 shadow-sm">
        <div className="mb-6 flex flex-col items-center text-center">
          <Link
            href="/"
            className="mb-3 flex h-12 w-12 items-center justify-center rounded-[14px] bg-[var(--primary)] text-[var(--primary-fg)]"
          >
            <Coffee className="h-6 w-6" />
          </Link>
          <h1 className="text-2xl font-bold text-[var(--text-primary)]">
            {t('تسجيل الدخول', 'Sign In')}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            {t(
              'ادخل إلى لوحة تحكم كافيهك لإدارة العملاء والمكافآت',
              'Access your Cafe Loyalty dashboard',
            )}
          </p>
        </div>

        {reason === 'expired' && !error && (
          <div
            role="status"
            className="mb-4 flex items-center gap-2.5 rounded-[12px] border border-[var(--warning)]/35 bg-[var(--warning)]/12 px-4 py-3 text-xs font-medium text-[var(--warning)]"
          >
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>
              {t(
                'انتهت صلاحية جلستك. يرجى تسجيل الدخول مرة أخرى للمتابعة.',
                'Your session has expired. Please sign in again to continue.',
              )}
            </span>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mb-4 rounded-[12px] border border-[var(--error)]/30 bg-[var(--error)]/10 px-4 py-3 text-xs font-medium text-[var(--error)]"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="login-identifier"
              className="mb-1.5 block text-xs font-semibold text-[var(--text-primary)]"
            >
              {t('البريد الإلكتروني أو رقم الهاتف', 'Email or Phone')}
            </label>
            <input
              id="login-identifier"
              type="text"
              required
              autoComplete="username"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              className="h-11 w-full rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              placeholder="you@cafe.com"
            />
          </div>

          <div>
            <label
              htmlFor="login-password"
              className="mb-1.5 block text-xs font-semibold text-[var(--text-primary)]"
            >
              {t('كلمة المرور', 'Password')}
            </label>
            <input
              id="login-password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="h-11 w-full rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
          </div>

          <Button type="submit" loading={submitting} className="w-full">
            {t('دخول', 'Sign In')}
          </Button>
        </form>

        {showDevDemoHint && (
          <div className="mt-5 rounded-[12px] bg-[var(--surface-muted)] p-3 text-xs text-[var(--text-secondary)]">
            <p className="font-semibold text-[var(--text-primary)]">
              {t('بيئة التطوير المحلية:', 'Local Development Mode:')}
            </p>
            <p className="mt-0.5">
              {t(
                'استخدم حسابك المسجل أو الحساب التجريبي المهيأ في قاعدة البيانات المحلية.',
                'Sign in with your registered or locally seeded development account.',
              )}
            </p>
          </div>
        )}

        <p className="mt-5 text-center text-xs text-[var(--text-secondary)]">
          {t('ليس لديك حساب بعد؟', "Don't have an account?")}{' '}
          <Link
            href="/register"
            className="font-semibold text-[var(--primary)] underline"
          >
            {t('إنشاء حساب كافيه جديد', 'Create Cafe Account')}
          </Link>
        </p>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-md p-8">
          <LoadingSkeleton rows={4} />
        </div>
      }
    >
      <LoginPageContent />
    </Suspense>
  );
}
