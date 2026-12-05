'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Coffee,
  Globe,
  Loader2,
  MapPin,
  MapPinOff,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Wallet,
  WifiOff,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useAppPreferences } from '@/providers/app-provider';
import { ApiError, apiRequest } from '@/services/api';
import {
  CheckinSuccessResponse,
  CustomerSessionState,
  FallbackQrResponse,
  PublicQrLandingResponse,
  VisitChallengeResponse,
} from '@/types/api';

type CheckinUiState =
  | 'loading'
  | 'inactive_loyalty_program'
  | 'new_customer'
  | 'returning_customer'
  | 'requesting_location'
  | 'location_accepted'
  | 'permission_denied'
  | 'poor_accuracy'
  | 'outside_radius'
  | 'challenge_expired'
  | 'duplicate_visit'
  | 'cashier_assistance'
  | 'successful_visit'
  | 'network_failure';

function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `chk_${crypto.randomUUID()}`;
  }
  return `chk_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

export default function CafeQrCheckinPage() {
  const params = useParams<{ cafeCode: string; branchCode: string }>();
  const cafeCode = params?.cafeCode ?? '';
  const branchCode = params?.branchCode ?? '';
  const { locale, toggleLocale, t } = useAppPreferences();

  const [uiState, setUiState] = useState<CheckinUiState>('loading');
  const [landing, setLanding] = useState<PublicQrLandingResponse | null>(null);
  const [sessionState, setSessionState] = useState<CustomerSessionState | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [challenge, setChallenge] = useState<VisitChallengeResponse | null>(null);
  const [fallbackQr, setFallbackQr] = useState<FallbackQrResponse | null>(null);
  const [manualPassToken, setManualPassToken] = useState('');
  const [checkinResult, setCheckinResult] = useState<CheckinSuccessResponse | null>(null);
  const [friendlyNotice, setFriendlyNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const redeemingRef = useRef(false);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => stopPolling(), [stopPolling]);

  const loadLanding = useCallback(async () => {
    if (!cafeCode || !branchCode) return;
    stopPolling();
    setUiState('loading');
    setFriendlyNotice(null);

    try {
      const [qrInfo, sess] = await Promise.all([
        apiRequest<PublicQrLandingResponse>(
          `/checkin/qr/${encodeURIComponent(cafeCode)}/${encodeURIComponent(branchCode)}`,
          { skipAuth: true },
        ),
        apiRequest<CustomerSessionState>('/customer-auth/session', {
          skipAuth: true,
        }),
      ]);

      setLanding(qrInfo);
      setSessionState(sess);

      if (sess.customer?.displayName) {
        setDisplayName(sess.customer.displayName);
      }

      if (!qrInfo.loyaltyProgram.active) {
        setUiState('inactive_loyalty_program');
        return;
      }

      setUiState(sess.authenticated ? 'returning_customer' : 'new_customer');
    } catch (err) {
      if (err instanceof ApiError && err.statusCode === 0) {
        setUiState('network_failure');
      } else {
        setFriendlyNotice(
          t(
            'رمز QR غير صالح أو أن هذا الفرع غير متاح حالياً.',
            'This QR code is invalid or the branch is currently unavailable.',
          ),
        );
        setUiState('inactive_loyalty_program');
      }
    }
  }, [cafeCode, branchCode, stopPolling, t]);

  useEffect(() => {
    loadLanding();
  }, [loadLanding]);

  const ensureSessionAndChallenge = useCallback(async (): Promise<VisitChallengeResponse> => {
    const trimmedName = displayName.trim();
    if (!sessionState?.authenticated) {
      if (!trimmedName) {
        throw new Error('NAME_REQUIRED');
      }
      // Pre-registration session avoids creating abandoned accounts before check-in completes
      await apiRequest('/customer-auth/pre-session', {
        method: 'POST',
        body: { displayName: trimmedName },
        skipAuth: true,
      });
    }

    const created = await apiRequest<VisitChallengeResponse>('/checkin/challenges', {
      method: 'POST',
      body: { cafeCode, branchCode },
      skipAuth: true,
    });
    setChallenge(created);
    return created;
  }, [branchCode, cafeCode, displayName, sessionState?.authenticated]);

  const mapBackendErrorToUiState = useCallback(
    (err: unknown) => {
      if (err instanceof ApiError) {
        if (err.statusCode === 0) {
          setUiState('network_failure');
          return;
        }
        const details = err.details as { code?: string } | undefined;
        const code = details?.code;

        switch (code) {
          case 'POOR_ACCURACY':
            setUiState('poor_accuracy');
            return;
          case 'OUTSIDE_RADIUS':
            setUiState('outside_radius');
            return;
          case 'CHALLENGE_EXPIRED':
          case 'PASS_EXPIRED':
            setUiState('challenge_expired');
            return;
          case 'DUPLICATE_VISIT_COOLDOWN':
          case 'CHALLENGE_ALREADY_USED':
          case 'PASS_ALREADY_USED':
            setUiState('duplicate_visit');
            return;
          case 'INACTIVE_LOYALTY_PROGRAM':
            setUiState('inactive_loyalty_program');
            return;
          case 'STALE_LOCATION':
          case 'INVALID_COORDINATES':
          case 'FUTURE_TIMESTAMP':
            setFriendlyNotice(
              t(
                'تعذر التحقق من دقة أو حداثة موقعك. يمكنك المحاولة مجدداً أو طلب مساعدة الكاشير.',
                'We could not verify a fresh location reading. Try again or ask the cashier for assistance.',
              ),
            );
            setUiState('poor_accuracy');
            return;
          default:
            setFriendlyNotice(
              t(
                'تعذر إتمام تسجيل الزيارة الآن. يمكنك المحاولة مرة أخرى أو طلب مساعدة الكاشير.',
                'Unable to complete check-in right now. Please try again or ask the cashier for help.',
              ),
            );
            setUiState('outside_radius');
            return;
        }
      }

      setUiState('network_failure');
    },
    [t],
  );

  const handleStartGpsCheckin = async () => {
    setFriendlyNotice(null);
    if (!sessionState?.authenticated && !displayName.trim()) {
      setFriendlyNotice(
        t('يرجى إدخال اسمك للمتابعة.', 'Please enter your display name to continue.'),
      );
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setUiState('permission_denied');
      return;
    }

    setBusy(true);
    setUiState('requesting_location');

    let activeChallenge: VisitChallengeResponse;
    try {
      activeChallenge = await ensureSessionAndChallenge();
    } catch (err) {
      setBusy(false);
      mapBackendErrorToUiState(err);
      return;
    }

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        setUiState('location_accepted');
        try {
          const res = await apiRequest<CheckinSuccessResponse>('/checkin/gps', {
            method: 'POST',
            body: {
              challengeId: activeChallenge.challengeId,
              latitude: position.coords.latitude,
              longitude: position.coords.longitude,
              accuracyMeters: position.coords.accuracy,
              capturedAt: new Date(position.timestamp || Date.now()).toISOString(),
              idempotencyKey: generateIdempotencyKey(),
              displayName: displayName.trim() || undefined,
            },
            skipAuth: true,
          });
          setCheckinResult(res);
          setSessionState((prev) => ({
            authenticated: true,
            isPreSession: false,
            customer: {
              displayName: res.customer.displayName,
              isAnonymous: true,
              createdAt: prev?.customer?.createdAt ?? new Date().toISOString(),
            },
            expiresAt: prev?.expiresAt ?? null,
          }));
          setUiState('successful_visit');
        } catch (err) {
          mapBackendErrorToUiState(err);
        } finally {
          setBusy(false);
        }
      },
      (geoError) => {
        setBusy(false);
        if (geoError.code === geoError.PERMISSION_DENIED) {
          setUiState('permission_denied');
        } else if (geoError.code === geoError.TIMEOUT) {
          setFriendlyNotice(
            t(
              'انتهت مهلة تحديد الموقع. حاول مجدداً أو استخدم مساعدة الكاشير.',
              'Location request timed out. Please retry or use Cashier Assistance.',
            ),
          );
          setUiState('poor_accuracy');
        } else {
          setUiState('permission_denied');
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 0,
      },
    );
  };

  const redeemPass = useCallback(
    async (opts: { passToken?: string; challengeId?: string }) => {
      if (redeemingRef.current) return;
      redeemingRef.current = true;
      setBusy(true);
      try {
        const res = await apiRequest<CheckinSuccessResponse>(
          '/checkin/fallback/redeem',
          {
            method: 'POST',
            body: {
              ...(opts.passToken ? { passToken: opts.passToken.trim() } : {}),
              ...(opts.challengeId ? { challengeId: opts.challengeId } : {}),
              idempotencyKey: generateIdempotencyKey(),
              displayName: displayName.trim() || undefined,
            },
            skipAuth: true,
          },
        );
        stopPolling();
        setCheckinResult(res);
        setUiState('successful_visit');
      } catch (err) {
        stopPolling();
        mapBackendErrorToUiState(err);
      } finally {
        redeemingRef.current = false;
        setBusy(false);
      }
    },
    [displayName, mapBackendErrorToUiState, stopPolling],
  );

  const handleOpenCashierAssistance = async () => {
    setFriendlyNotice(null);
    if (!sessionState?.authenticated && !displayName.trim()) {
      setFriendlyNotice(
        t('يرجى إدخال اسمك أولاً لطلب مساعدة الكاشير.', 'Please enter your display name first.'),
      );
      setUiState('new_customer');
      return;
    }

    setBusy(true);
    stopPolling();
    try {
      const activeChallenge = challenge ?? (await ensureSessionAndChallenge());
      const fb = await apiRequest<FallbackQrResponse>('/checkin/fallback/qr', {
        method: 'POST',
        body: {
          challengeId: activeChallenge.challengeId,
          displayName: displayName.trim() || undefined,
        },
        skipAuth: true,
      });
      setFallbackQr(fb);
      setUiState('cashier_assistance');

      // Poll for cashier Visit Pass issuance every 2.5s
      pollTimerRef.current = setInterval(async () => {
        try {
          const status = await apiRequest<{
            status: string;
            passIssued: boolean;
          }>(`/checkin/fallback/status/${activeChallenge.challengeId}`, {
            skipAuth: true,
          });
          if (status.passIssued && status.status === 'ISSUED') {
            await redeemPass({ challengeId: activeChallenge.challengeId });
          } else if (status.status === 'EXPIRED') {
            stopPolling();
            setUiState('challenge_expired');
          }
        } catch {
          // Ignore transient poll errors
        }
      }, 2500);
    } catch (err) {
      mapBackendErrorToUiState(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--bg)] px-4 py-6 text-[var(--text)]">
      <div className="mx-auto max-w-md">
        {/* Top Bar */}
        <div className="mb-5 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-600 text-white shadow-sm">
              <Coffee className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-bold leading-tight">
                {landing?.cafe.name || t('برنامج الولاء', 'Cafe Loyalty')}
              </p>
              {landing?.branch.name && (
                <p className="text-xs text-[var(--text-secondary)]">
                  {landing.branch.name}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {sessionState?.authenticated && (
              <Link
                href="/wallet"
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold hover:bg-[var(--surface-hover)]"
              >
                <Wallet className="h-3.5 w-3.5" />
                <span>{t('محفظتي', 'Wallet')}</span>
              </Link>
            )}
            <button
              type="button"
              onClick={toggleLocale}
              className="inline-flex items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-semibold hover:bg-[var(--surface-hover)]"
            >
              <Globe className="h-3.5 w-3.5" />
              <span>{locale === 'ar' ? 'EN' : 'عربي'}</span>
            </button>
          </div>
        </div>

        {/* Main Card */}
        <div className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-sm">
          {uiState === 'loading' && (
            <div className="flex flex-col items-center py-12 text-center">
              <Loader2 className="mb-3 h-8 w-8 animate-spin text-amber-600" />
              <p className="text-sm font-medium text-[var(--text-secondary)]">
                {t('جاري تحميل بيانات الفرع...', 'Loading branch details...')}
              </p>
            </div>
          )}

          {uiState === 'network_failure' && (
            <div className="flex flex-col items-center py-8 text-center">
              <WifiOff className="mb-3 h-10 w-10 text-rose-500" />
              <h1 className="mb-1 text-lg font-bold">
                {t('تعذر الاتصال بالإنترنت', 'Connection issue')}
              </h1>
              <p className="mb-5 text-sm text-[var(--text-secondary)]">
                {t(
                  'تحقق من اتصالك بالشبكة وحاول مرة أخرى.',
                  'Please check your internet connection and try again.',
                )}
              </p>
              <button
                type="button"
                onClick={loadLanding}
                className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-amber-600 px-4 py-3 text-sm font-semibold text-white hover:bg-amber-700"
              >
                <RefreshCw className="h-4 w-4" />
                <span>{t('إعادة المحاولة', 'Retry')}</span>
              </button>
            </div>
          )}

          {uiState === 'inactive_loyalty_program' && (
            <div className="flex flex-col items-center py-8 text-center">
              <AlertTriangle className="mb-3 h-10 w-10 text-amber-500" />
              <h1 className="mb-1 text-lg font-bold">
                {t('برنامج الولاء غير نشط حالياً', 'Loyalty program unavailable')}
              </h1>
              <p className="text-sm text-[var(--text-secondary)]">
                {friendlyNotice ||
                  t(
                    'هذا المقهى لا يفعّل برنامج الولاء في الوقت الحالي.',
                    'This cafe does not currently have an active loyalty program.',
                  )}
              </p>
            </div>
          )}

          {(uiState === 'new_customer' || uiState === 'returning_customer') && (
            <div>
              <div className="mb-5 text-center">
                <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-amber-600 dark:bg-amber-950/40">
                  {uiState === 'returning_customer' ? (
                    <UserCheck className="h-7 w-7" />
                  ) : (
                    <Sparkles className="h-7 w-7" />
                  )}
                </div>
                <h1 className="text-xl font-bold">
                  {uiState === 'returning_customer'
                    ? t(
                        `أهلاً بعودتك، ${sessionState?.customer?.displayName}!`,
                        `Welcome back, ${sessionState?.customer?.displayName}!`,
                      )
                    : t('سجّل زيارتك واكسب النقاط', 'Check in & earn rewards')}
                </h1>
                <p className="mt-1 text-sm text-[var(--text-secondary)]">
                  {landing?.loyaltyProgram.type === 'POINTS_BASED'
                    ? t(
                        `اكسب ${landing.loyaltyProgram.pointsPerVisit} نقطة عند تأكيد زيارتك في ${landing.branch.name}`,
                        `Earn ${landing.loyaltyProgram.pointsPerVisit} points for checking in at ${landing.branch.name}`,
                      )
                    : t(
                        `سجّل زيارتك في ${landing?.branch.name}`,
                        `Verify your visit at ${landing?.branch.name}`,
                      )}
                </p>
              </div>

              {uiState === 'new_customer' && (
                <div className="mb-4">
                  <label className="mb-1.5 block text-xs font-semibold text-[var(--text-secondary)]">
                    {t('الاسم الظاهر (بدون بريد أو رقم هاتف)', 'Display name (no email or phone required)')}
                  </label>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    maxLength={80}
                    placeholder={t('مثال: أحمد', 'e.g. Alex')}
                    className="h-12 w-full rounded-2xl border border-[var(--border)] bg-[var(--bg)] px-4 text-sm outline-none focus:border-amber-500"
                  />
                  <p className="mt-1.5 text-[11px] text-[var(--text-secondary)]">
                    {t(
                      'حسابك محفوظ في هذا المتصفح. مسح بيانات المتصفح قد يؤدي لفقدان الوصول للحساب.',
                      'Your anonymous account is stored in this browser session. Clearing cookies may lose access.',
                    )}
                  </p>
                </div>
              )}

              {/* Privacy & GPS Explanation */}
              <div className="mb-5 rounded-2xl border border-amber-200/60 bg-amber-50/60 p-3.5 text-xs text-amber-900 dark:border-amber-900/40 dark:bg-amber-950/30 dark:text-amber-200">
                <div className="flex items-start gap-2.5">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                  <p>
                    {t(
                      'نطلب موقعك مرة واحدة فقط أثناء تسجيل الزيارة للتحقق من وجودك داخل الفرع. لا نقوم بتتبع موقعك في الخلفية ولا نحفظ إحداثياتك.',
                      'We request your location once during check-in to verify you are at this branch. We never track you in the background or store raw coordinates.',
                    )}
                  </p>
                </div>
              </div>

              {friendlyNotice && (
                <p className="mb-4 rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
                  {friendlyNotice}
                </p>
              )}

              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleStartGpsCheckin}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-amber-600 px-4 py-3.5 text-sm font-semibold text-white shadow-sm hover:bg-amber-700 disabled:opacity-60"
                >
                  <MapPin className="h-4 w-4" />
                  <span>{t('تسجيل الزيارة بالموقع (GPS)', 'Check in with Location')}</span>
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={handleOpenCashierAssistance}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--bg)] px-4 py-3 text-sm font-semibold hover:bg-[var(--surface-hover)] disabled:opacity-60"
                >
                  <QrCode className="h-4 w-4" />
                  <span>{t('مساعدة الكاشير (بدون GPS)', 'Ask Cashier for Check-in')}</span>
                </button>
              </div>
            </div>
          )}

          {(uiState === 'requesting_location' || uiState === 'location_accepted') && (
            <div className="flex flex-col items-center py-10 text-center">
              <Loader2 className="mb-3 h-9 w-9 animate-spin text-amber-600" />
              <h2 className="mb-1 text-base font-bold">
                {uiState === 'requesting_location'
                  ? t('جاري طلب الموقع...', 'Requesting your location...')
                  : t('تم استلام الموقع، جاري التحقق...', 'Location received, verifying...')}
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                {t(
                  'يرجى السماح بالوصول إلى الموقع عند ظهور رسالة المتصفح.',
                  'Please allow location access when prompted by your browser.',
                )}
              </p>
            </div>
          )}

          {(uiState === 'permission_denied' ||
            uiState === 'poor_accuracy' ||
            uiState === 'outside_radius') && (
            <div className="flex flex-col items-center py-6 text-center">
              <MapPinOff className="mb-3 h-10 w-10 text-amber-600" />
              <h2 className="mb-1 text-lg font-bold">
                {uiState === 'permission_denied'
                  ? t('لم يتم السماح بالوصول للموقع', 'Location permission unavailable')
                  : uiState === 'poor_accuracy'
                    ? t('إشارة الموقع غير دقيقة بما يكفي', 'Weak GPS signal')
                    : t('أنت خارج نطاق تسجيل الزيارة', 'Outside check-in area')}
              </h2>
              <p className="mb-5 text-sm text-[var(--text-secondary)]">
                {friendlyNotice ||
                  (uiState === 'permission_denied'
                    ? t(
                        'لا مشكلة! يمكنك تسجيل زيارتك فوراً عبر مساعدة الكاشير.',
                        'No problem! You can still check in immediately using Cashier Assistance.',
                      )
                    : uiState === 'poor_accuracy'
                      ? t(
                          'حاول الاقتراب من نافذة أو إعادة المحاولة، أو استخدم مساعدة الكاشير.',
                          'Try refreshing your location or ask the cashier to confirm your visit.',
                        )
                      : t(
                          'تأكد من وجودك داخل الفرع ثم أعد المحاولة، أو اطلب مساعدة الكاشير.',
                          'Make sure you are inside the branch and retry, or ask the cashier for assistance.',
                        ))}
              </p>
              <div className="w-full space-y-2.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleOpenCashierAssistance}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-amber-600 px-4 py-3 text-sm font-semibold text-white hover:bg-amber-700"
                >
                  <QrCode className="h-4 w-4" />
                  <span>{t('استخدام مساعدة الكاشير', 'Use Cashier Assistance')}</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleStartGpsCheckin}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--bg)] px-4 py-3 text-sm font-semibold hover:bg-[var(--surface-hover)]"
                >
                  <RefreshCw className="h-4 w-4" />
                  <span>{t('إعادة محاولة GPS', 'Retry GPS Check-in')}</span>
                </button>
              </div>
            </div>
          )}

          {uiState === 'challenge_expired' && (
            <div className="flex flex-col items-center py-8 text-center">
              <Clock className="mb-3 h-10 w-10 text-amber-600" />
              <h2 className="mb-1 text-lg font-bold">
                {t('انتهت صلاحية جلسة التحقق', 'Check-in session expired')}
              </h2>
              <p className="mb-5 text-sm text-[var(--text-secondary)]">
                {t(
                  'لأمانك، تنتهي صلاحية التحقق خلال دقيقتين. اضغط للتجديد.',
                  'For your security, check-in challenges expire quickly. Tap below to refresh.',
                )}
              </p>
              <button
                type="button"
                onClick={() => {
                  setChallenge(null);
                  setFallbackQr(null);
                  setUiState(
                    sessionState?.authenticated
                      ? 'returning_customer'
                      : 'new_customer',
                  );
                }}
                className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-amber-600 px-4 py-3 text-sm font-semibold text-white hover:bg-amber-700"
              >
                <RefreshCw className="h-4 w-4" />
                <span>{t('بدء تحقق جديد', 'Start Fresh Check-in')}</span>
              </button>
            </div>
          )}

          {uiState === 'duplicate_visit' && (
            <div className="flex flex-col items-center py-8 text-center">
              <CheckCircle2 className="mb-3 h-10 w-10 text-emerald-600" />
              <h2 className="mb-1 text-lg font-bold">
                {t('تم تسجيل زيارتك مسبقاً', 'Already checked in')}
              </h2>
              <p className="mb-5 text-sm text-[var(--text-secondary)]">
                {t(
                  'لقد قمت بتسجيل زيارة في هذا الفرع مؤخراً. يمكنك متابعة رصيدك من المحفظة.',
                  'You recently checked in at this branch. View your points and rewards in your wallet.',
                )}
              </p>
              <Link
                href="/wallet"
                className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-amber-600 px-4 py-3 text-sm font-semibold text-white hover:bg-amber-700"
              >
                <Wallet className="h-4 w-4" />
                <span>{t('الذهاب إلى محفظتي', 'Open My Wallet')}</span>
              </Link>
            </div>
          )}

          {uiState === 'cashier_assistance' && fallbackQr && (
            <div className="text-center">
              <h2 className="mb-1 text-lg font-bold">
                {t('مساعدة الكاشير', 'Cashier Assistance')}
              </h2>
              <p className="mb-4 text-xs text-[var(--text-secondary)]">
                {t(
                  'اعرض هذا الرمز المؤقت على الكاشير لتأكيد زيارتك. سيتم تحديث الصفحة تلقائياً فور التأكيد.',
                  'Show this temporary QR code to the cashier to confirm your visit. This page updates automatically once approved.',
                )}
              </p>

              <div className="mx-auto mb-4 inline-flex rounded-2xl border border-[var(--border)] bg-white p-4 shadow-xs">
                <QRCodeSVG value={fallbackQr.fallbackCode} size={196} />
              </div>

              <p className="mb-4 font-mono text-xs text-[var(--text-secondary)] break-all">
                {fallbackQr.fallbackCode}
              </p>

              <div className="mb-4 flex items-center justify-center gap-2 text-xs text-amber-600">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>
                  {t('بانتظار تأكيد الكاشير...', 'Waiting for cashier confirmation...')}
                </span>
              </div>

              {/* Optional manual pass code entry */}
              <div className="mt-4 border-t border-[var(--border)] pt-4 text-start">
                <label className="mb-1 block text-[11px] font-semibold text-[var(--text-secondary)]">
                  {t('أو أدخل رمز تصريح الزيارة من الكاشير', 'Or enter Visit Pass code from cashier')}
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={manualPassToken}
                    onChange={(e) => setManualPassToken(e.target.value)}
                    placeholder="vp_..."
                    className="h-10 flex-1 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 font-mono text-xs"
                  />
                  <button
                    type="button"
                    disabled={busy || !manualPassToken.trim()}
                    onClick={() => redeemPass({ passToken: manualPassToken })}
                    className="rounded-xl bg-amber-600 px-3.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                  >
                    {t('تأكيد', 'Redeem')}
                  </button>
                </div>
              </div>
            </div>
          )}

          {uiState === 'successful_visit' && checkinResult && (
            <div className="flex flex-col items-center py-6 text-center">
              <div className="mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 dark:bg-emerald-950/50">
                <CheckCircle2 className="h-9 w-9" />
              </div>
              <h2 className="mb-1 text-xl font-bold">
                {t('تم تسجيل زيارتك بنجاح!', 'Check-in confirmed!')}
              </h2>
              <p className="mb-4 text-sm text-[var(--text-secondary)]">
                {checkinResult.visit.cafe.name} — {checkinResult.visit.branch.name}
              </p>

              <div className="mb-6 w-full rounded-2xl bg-emerald-50/70 p-4 dark:bg-emerald-950/30">
                {checkinResult.visit.pointsAwarded > 0 ? (
                  <p className="text-lg font-bold text-emerald-700 dark:text-emerald-300">
                    +{checkinResult.visit.pointsAwarded}{' '}
                    {t('نقطة مكتسبة', 'Points Earned')}
                  </p>
                ) : (
                  <p className="text-lg font-bold text-emerald-700 dark:text-emerald-300">
                    +1 {t('زيارة مؤهلة', 'Qualifying Visit')}
                  </p>
                )}
                {checkinResult.newPointsBalance !== null && (
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    {t('رصيدك الحالي في هذا المقهى:', 'Current balance at this cafe:')}{' '}
                    <span className="font-bold">{checkinResult.newPointsBalance}</span>
                  </p>
                )}
              </div>

              <Link
                href="/wallet"
                className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-amber-600 px-4 py-3.5 text-sm font-semibold text-white hover:bg-amber-700"
              >
                <Wallet className="h-4 w-4" />
                <span>{t('عرض محفظتي ومكافآتي', 'View My Wallet & Rewards')}</span>
              </Link>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
