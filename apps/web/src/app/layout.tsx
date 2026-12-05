import type { Metadata } from 'next';
import { Cairo, Inter } from 'next/font/google';
import { AppPreferencesProvider } from '@/providers/app-provider';
import { AuthProvider } from '@/providers/auth-provider';
import { ToastProvider } from '@/components/ui/toast';
import './globals.css';

const cairo = Cairo({
  subsets: ['arabic', 'latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-cairo',
  display: 'swap',
});

const inter = Inter({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-inter',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Cafe Loyalty Platform — لوحة تحكم ولاء العملاء',
  description:
    'Multi-Tenant Cafe Loyalty SaaS Platform — QR Membership, Independent Loyalty Programs, Purchases & Rewards.',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="ar"
      dir="rtl"
      className={`${cairo.variable} ${inter.variable}`}
      suppressHydrationWarning
    >
      <body className="min-h-screen antialiased">
        <AppPreferencesProvider>
          <ToastProvider>
            <AuthProvider>{children}</AuthProvider>
          </ToastProvider>
        </AppPreferencesProvider>
      </body>
    </html>
  );
}
