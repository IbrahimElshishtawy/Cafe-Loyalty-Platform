import { timingSafeEqual } from 'crypto';
import type { Response } from 'express';
import { generateSecureToken } from './crypto.util';

export const ACCESS_COOKIE_NAME = 'cl_access';
export const REFRESH_COOKIE_NAME = 'cl_refresh';
export const CSRF_COOKIE_NAME = 'cl_csrf';
export const CUSTOMER_SESSION_COOKIE_NAME = 'cl_cust_session';

export function parseCookies(cookieHeader?: string): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

export function setAuthCookies(
  res: Response,
  accessToken: string,
  refreshToken: string,
): string {
  const isProd = process.env.NODE_ENV === 'production';
  const csrfToken = generateSecureToken(24);

  res.cookie(ACCESS_COOKIE_NAME, accessToken, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/',
    maxAge: 15 * 60 * 1000, // 15m
  });

  res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/api/v1/auth',
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7d
  });

  res.cookie(CSRF_COOKIE_NAME, csrfToken, {
    httpOnly: false,
    secure: isProd,
    sameSite: 'lax',
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7d
  });

  res.setHeader('X-CSRF-Token', csrfToken);
  return csrfToken;
}

export function clearAuthCookies(res: Response): void {
  const isProd = process.env.NODE_ENV === 'production';

  res.clearCookie(ACCESS_COOKIE_NAME, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/',
  });

  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/api/v1/auth',
  });

  res.clearCookie(CSRF_COOKIE_NAME, {
    httpOnly: false,
    secure: isProd,
    sameSite: 'lax',
    path: '/',
  });
}

export function setCustomerSessionCookies(
  res: Response,
  sessionToken: string,
  maxAgeMs: number = 30 * 24 * 60 * 60 * 1000,
): string {
  const isProd = process.env.NODE_ENV === 'production';
  const csrfToken = generateSecureToken(24);

  res.cookie(CUSTOMER_SESSION_COOKIE_NAME, sessionToken, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/',
    maxAge: maxAgeMs,
  });

  res.cookie(CSRF_COOKIE_NAME, csrfToken, {
    httpOnly: false,
    secure: isProd,
    sameSite: 'lax',
    path: '/',
    maxAge: maxAgeMs,
  });

  res.setHeader('X-CSRF-Token', csrfToken);
  return csrfToken;
}

export function clearCustomerSessionCookies(res: Response): void {
  const isProd = process.env.NODE_ENV === 'production';

  res.clearCookie(CUSTOMER_SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/',
  });

  res.clearCookie(CSRF_COOKIE_NAME, {
    httpOnly: false,
    secure: isProd,
    sameSite: 'lax',
    path: '/',
  });
}

export function safeTokenEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}
