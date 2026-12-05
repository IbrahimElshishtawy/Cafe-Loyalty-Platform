'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Coffee } from 'lucide-react';
import { Button } from '@/components/ui/primitives';
import { getDefaultRouteForUser } from '@/lib/permissions';
import { useAppPreferences } from '@/providers/app-provider';
import { useAuth } from '@/providers/auth-provider';
import { apiRequest, formatApiError } from '@/services/api';

export default function RegisterPage() {
  const router = useRouter();
  const { t } = useAppPreferences();
  const { user, activeTenant, loading, register, refreshSession } = useAuth();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [cafeName, setCafeName] = useState('');
  const [branchName, setBranchName] = useState('Main Branch');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (loading || !user || submitting) return;
    router.replace(getDefaultRouteForUser(user, activeTenant));
  }, [loading, user, activeTenant, submitting, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await register({ fullName, email, password });

      const slug =
        cafeName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '') || `cafe-${Date.now()}`;

      const tenant = await apiRequest<{ id: string }>('/tenants', {
        method: 'POST',
        body: { name: cafeName, slug: `${slug}-${Date.now().toString().slice(-4)}`, planCode: 'growth' },
      });

      const cafe = await apiRequest<{ id: string }>('/cafes', {
        method: 'POST',
        tenantId: tenant.id,
        body: { name: cafeName },
      });

      await apiRequest(`/cafes/${cafe.id}/branches`, {
        method: 'POST',
        tenantId: tenant.id,
        body: { name: branchName || 'Main Branch' },
      });

      const snapshot = await refreshSession();
      router.replace(getDefaultRouteForUser(snapshot.user, snapshot.activeTenant));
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
            {t('إنشاء حساب كافيه جديد', 'Create Your Cafe Account')}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            {t(
              'ابدأ برنامج الولاء الرقمي لكافيهك خلال دقيقة',
              'Launch your digital loyalty program in a minute',
            )}
          </p>
        </div>

        {error && (
          <div className="mb-4 rounded-[12px] border border-[var(--error)]/30 bg-[var(--error)]/10 px-4 py-3 text-xs font-medium text-[var(--error)]">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-semibold">
              {t('الاسم الكامل', 'Full Name')}
            </label>
            <input
              type="text"
              required
              minLength={2}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="h-11 w-full rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold">
              {t('البريد الإلكتروني', 'Email')}
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="h-11 w-full rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold">
              {t('كلمة المرور (8 أحرف على الأقل)', 'Password (min 8 chars)')}
            </label>
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="h-11 w-full rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold">
                {t('اسم الكافيه', 'Cafe Name')}
              </label>
              <input
                type="text"
                required
                value={cafeName}
                onChange={(e) => setCafeName(e.target.value)}
                placeholder="Roast & Brew"
                className="h-11 w-full rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold">
                {t('الفرع الرئيسي', 'Main Branch')}
              </label>
              <input
                type="text"
                required
                value={branchName}
                onChange={(e) => setBranchName(e.target.value)}
                className="h-11 w-full rounded-[12px] border border-[var(--border)] bg-[var(--bg)] px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
            </div>
          </div>

          <Button type="submit" loading={submitting} className="mt-2 w-full">
            {t('إنشاء الكافيه والدخول للوحة التحكم', 'Create Cafe & Open Dashboard')}
          </Button>
        </form>

        <p className="mt-5 text-center text-xs text-[var(--text-secondary)]">
          {t('لديك حساب بالفعل؟', 'Already have an account?')}{' '}
          <Link
            href="/login"
            className="font-semibold text-[var(--primary)] underline"
          >
            {t('تسجيل الدخول', 'Sign In')}
          </Link>
        </p>
      </div>
    </div>
  );
}
