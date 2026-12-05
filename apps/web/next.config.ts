import type { NextConfig } from 'next';

const isDev = process.env.NODE_ENV === 'development';

const apiOrigin = (() => {
  try {
    return new URL(
      process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000/api/v1',
    ).origin;
  } catch {
    return 'http://localhost:3000';
  }
})();

const isHttpsApiOrigin = apiOrigin.startsWith('https://');

/**
 * Content Security Policy:
 * - `'unsafe-eval'` is strictly isolated to local development (React Fast Refresh / webpack dev)
 *   and is REMOVED in production builds.
 * - `'unsafe-inline'` currently remains on `script-src` solely for Next.js 15 static-route
 *   RSC hydration scripts (`self.__next_f.push`), and on `style-src` for Tailwind/Recharts
 *   inline style attributes. Because `'unsafe-inline'` is still present, this policy is NOT
 *   claimed to be a strict nonce-based CSP; see `docs/PHASE_6_1_SECURITY_REVIEW.md` for the
 *   nonce-CSP evaluation and Phase 6.5 browser-verified migration path.
 */
const scriptSrc = isDev
  ? "script-src 'self' 'unsafe-inline' 'unsafe-eval'"
  : "script-src 'self' 'unsafe-inline'";

const connectSrc = isDev
  ? `connect-src 'self' ${apiOrigin} ws: wss:`
  : `connect-src 'self' ${apiOrigin}`;

const cspDirectives = [
  "default-src 'self'",
  scriptSrc,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${apiOrigin} https:`,
  "font-src 'self' data:",
  connectSrc,
  "frame-src 'none'",
  "object-src 'none'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  ...(!isDev && isHttpsApiOrigin ? ['upgrade-insecure-requests'] : []),
];

const securityHeaders = [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  {
    key: 'Permissions-Policy',
    value: 'camera=(self), geolocation=(self), microphone=()',
  },
  {
    key: 'Strict-Transport-Security',
    value: 'max-age=31536000; includeSubDomains',
  },
  {
    key: 'Content-Security-Policy',
    value: cspDirectives.join('; '),
  },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
