import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import {
  ACCESS_COOKIE_NAME,
  CSRF_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  parseCookies,
  safeTokenEquals,
} from '../utilities/cookie.util';

const STATE_CHANGING_METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);

@Injectable()
export class CsrfGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    const method = String(req.method || 'GET').toUpperCase();

    if (!STATE_CHANGING_METHODS.has(method)) {
      return true;
    }

    // Bearer-authenticated API/mobile clients are not vulnerable to cookie CSRF
    const authHeader = req.headers?.authorization as string | undefined;
    if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
      return true;
    }

    const cookies = parseCookies(req.headers?.cookie);
    const hasAuthCookie = Boolean(
      cookies[ACCESS_COOKIE_NAME] || cookies[REFRESH_COOKIE_NAME],
    );

    // Unauthenticated requests (e.g. initial login/register with no session cookie)
    if (!hasAuthCookie) {
      return true;
    }

    // Allow login/register even if a stale cookie is present in the browser
    const path = String(req.originalUrl || req.url || '');
    if (path.endsWith('/auth/login') || path.endsWith('/auth/register')) {
      return true;
    }

    const csrfCookie = cookies[CSRF_COOKIE_NAME];
    const csrfHeader = req.headers?.['x-csrf-token'] as string | undefined;

    if (!csrfCookie || !csrfHeader || !safeTokenEquals(csrfCookie, csrfHeader)) {
      throw new ForbiddenException('Invalid or missing CSRF token');
    }

    return true;
  }
}
