'use client';

import Link from 'next/link';
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Check,
  Coffee,
  Gift,
  Globe,
  Moon,
  QrCode,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { Button } from '@/components/ui/primitives';
import { useAppPreferences } from '@/providers/app-provider';

export default function LandingPage() {
  const { locale, dir, theme, toggleLocale, toggleTheme, t } =
    useAppPreferences();
  const ArrowIcon = dir === 'rtl' ? ArrowLeft : ArrowRight;

  const features = [
    {
      icon: QrCode,
      title: t('عضوية رقمية عبر QR', 'Static QR Membership'),
      desc: t(
        'كل فرع يمتلك QR دائم للانضمام وبدء الزيارة، وكل عميل يحصل على بطاقة رقمية وQR شخصي آمن.',
        'Every branch gets a permanent QR to start visits, and every customer gets a secure digital card.',
      ),
    },
    {
      icon: Gift,
      title: t('برنامج ولاء مستقل لكل كافيه', 'Independent Loyalty Engine'),
      desc: t(
        'اختر بين نظام النقاط أو عدد الزيارات أو إجمالي الإنفاق بقواعد ومكافآت مستقلة تماماً لكافيهك.',
        'Choose Points, Visits, or Spending programs with fully isolated rules, balances, and rewards.',
      ),
    },
    {
      icon: BarChart3,
      title: t('متابعة المشتريات والزيارات', 'Live Operations & Analytics'),
      desc: t(
        'تسجيل سريع للمشتريات من الكاشير مع حماية ضد التكرار وسجل حركات غير قابل للتعديل.',
        'Fast cashier workflows with idempotency protection and immutable append-only ledgers.',
      ),
    },
    {
      icon: ShieldCheck,
      title: t('أمان وعزل كامل للبيانات', 'Enterprise Multi-Tenant Isolation'),
      desc: t(
        'عزل كامل بين الكافيهات وصلاحيات دقيقة للمالك والمدير والكاشير مع سجل تدقيق لكل عملية.',
        'Strict tenant and cafe isolation with role-based permissions and full audit trails.',
      ),
    },
  ];

  const plans = [
    {
      name: 'Starter',
      subtitle: t('للكافيهات الناشئة', 'For single-branch cafes'),
      items: [
        t('عضوية رقمية ورموز QR دائمة', 'Digital membership & static QR'),
        t('برنامج ولاء مستقل (نقاط / زيارات / إنفاق)', 'Independent loyalty engine'),
        t('فرع واحد حتى 5 موظفين', '1 branch & up to 5 staff'),
      ],
      highlighted: false,
    },
    {
      name: 'Growth',
      subtitle: t('للكافيهات المتنامية', 'For growing coffee brands'),
      items: [
        t('كل مميزات Starter', 'Everything in Starter'),
        t('حتى 5 فروع و20 موظفاً', 'Up to 5 branches & 20 staff'),
        t('حملات تسويقية وتقارير متقدمة', 'Campaigns & advanced reports'),
      ],
      highlighted: true,
    },
    {
      name: 'Pro',
      subtitle: t('لسلاسل الكافيهات', 'For multi-branch chains'),
      items: [
        t('كل مميزات Growth', 'Everything in Growth'),
        t('فروع متعددة وإشعارات Geofencing', 'Multi-branch & Geofencing alerts'),
        t('تحليلات متقدمة ودعم مخصص', 'Advanced analytics & priority support'),
      ],
      highlighted: false,
    },
  ];

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text-primary)]">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--surface)]/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-[12px] bg-[var(--primary)] text-[var(--primary-fg)]">
              <Coffee className="h-5 w-5" />
            </div>
            <span className="text-base font-bold">Cafe Loyalty</span>
          </Link>

          <div className="flex items-center gap-2">
            <button
              onClick={toggleLocale}
              className="flex h-9 items-center gap-1.5 rounded-[10px] border border-[var(--border)] px-3 text-xs font-semibold hover:bg-[var(--surface-muted)]"
            >
              <Globe className="h-3.5 w-3.5 text-[var(--accent)]" />
              {locale === 'ar' ? 'EN' : 'عربي'}
            </button>
            <button
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className="flex h-9 w-9 items-center justify-center rounded-[10px] border border-[var(--border)] hover:bg-[var(--surface-muted)]"
            >
              {theme === 'light' ? (
                <Moon className="h-4 w-4" />
              ) : (
                <Sun className="h-4 w-4 text-[var(--accent)]" />
              )}
            </button>
            <Link href="/login">
              <Button variant="ghost" size="sm">
                {t('تسجيل الدخول', 'Sign In')}
              </Button>
            </Link>
            <Link href="/register">
              <Button size="sm">{t('ابدأ الآن', 'Get Started')}</Button>
            </Link>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:py-24">
        <div className="mx-auto max-w-3xl text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-[var(--accent)]/40 bg-[var(--accent)]/15 px-3.5 py-1 text-xs font-semibold text-[var(--primary)]">
            <Coffee className="h-3.5 w-3.5" />
            {t('منصة SaaS لإدارة ولاء عملاء الكافيهات', 'Multi-Tenant Cafe Loyalty SaaS')}
          </span>
          <h1 className="mt-5 text-3xl font-bold leading-tight tracking-tight sm:text-5xl">
            {t(
              'حوّل كل كوب قهوة إلى علاقة دائمة مع عملائك',
              'Turn every cup of coffee into a lasting customer relationship',
            )}
          </h1>
          <p className="mt-5 text-base leading-relaxed text-[var(--text-secondary)] sm:text-lg">
            {t(
              'نظام موحد لإدارة العضويات الرقمية، رموز QR، المشتريات، النقاط، والمكافآت بدون الحاجة لتطوير تطبيق خاص لكافيهك.',
              'Launch digital memberships, static QR visit tracking, purchase-based points, and rewards for your cafe in minutes.',
            )}
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link href="/register">
              <Button size="lg">
                <span>{t('أنشئ حساب كافيهك مجاناً', 'Create Your Cafe Account')}</span>
                <ArrowIcon className="h-4 w-4" />
              </Button>
            </Link>
            <Link href="/login">
              <Button variant="secondary" size="lg">
                {t('دخول لوحة التحكم', 'Open Cafe Dashboard')}
              </Button>
            </Link>
          </div>
        </div>

        {/* Features */}
        <div className="mt-16 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {features.map((f) => {
            const Icon = f.icon;
            return (
              <div
                key={f.title}
                className="rounded-[20px] border border-[var(--border)] bg-[var(--surface)] p-6 shadow-xs"
              >
                <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-[12px] bg-[var(--accent)]/18 text-[var(--primary)]">
                  <Icon className="h-5 w-5" />
                </div>
                <h3 className="text-base font-bold">{f.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
                  {f.desc}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Plans */}
      <section className="border-t border-[var(--border)] bg-[var(--surface)]/60 py-16">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="mb-10 text-center">
            <h2 className="text-2xl font-bold sm:text-3xl">
              {t('خطط اشتراك مرنة لكل كافيه', 'Flexible SaaS Plans')}
            </h2>
            <p className="mt-2 text-sm text-[var(--text-secondary)]">
              {t(
                'ابدأ ببساطة وتوسع مع نمو فروعك وعملائك.',
                'Start simple and scale seamlessly across branches.',
              )}
            </p>
          </div>

          <div className="grid gap-6 md:grid-cols-3">
            {plans.map((plan) => (
              <div
                key={plan.name}
                className={`rounded-[20px] border p-6 ${
                  plan.highlighted
                    ? 'border-[var(--accent)] bg-[var(--surface)] shadow-md ring-1 ring-[var(--accent)]/40'
                    : 'border-[var(--border)] bg-[var(--surface)]'
                }`}
              >
                <h3 className="text-xl font-bold">{plan.name}</h3>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  {plan.subtitle}
                </p>
                <ul className="mt-5 space-y-2.5 text-sm">
                  {plan.items.map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-[var(--success)]" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
                <Link href="/register" className="mt-6 block">
                  <Button
                    variant={plan.highlighted ? 'primary' : 'secondary'}
                    className="w-full"
                  >
                    {t('ابدأ بهذه الخطة', 'Choose Plan')}
                  </Button>
                </Link>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
