'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Coffee } from 'lucide-react';
import { Button } from '@/components/ui/primitives';
import { useAppPreferences } from '@/providers/app-provider';
import { useAuth } from '@/providers/auth-provider';

export default function LoginPage() {
  const router = useRouter();
  const { t } = useAppPreferences();
  const { login } = useAuth();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const showDevDemoHint =
    process.env.NODE_ENV === 'development' &&
    process.env.NEXT_PUBLIC_SHOW_DEMO_CREDENTIALS === 'true';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(identifier, password);
      router.push('/dashboard');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : t('فشل تسجيل الدخول', 'Sign in failed'),
      );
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

        {error && (
          <div className="mb-4 rounded-[12px] border border-[var(--error)]/30 bg-[var(--error)]/10 px-4 py-3 text-xs font-medium text-[var(--error)]">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[var(--text-primary)]">
              {t('البريد الإلكتروني أو رقم الهاتف', 'Email or Phone')}
            </label>
            <input
              type="text"
              required
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              className="h-11 w-full rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              placeholder="you@cafe.com"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[var(--text-primary)]">
              {t('كلمة المرور', 'Password')}
            </label>
            <input
              type="password"
              required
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
