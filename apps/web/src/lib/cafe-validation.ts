import { formatIntegerCount, formatMonetaryAmount, type AppLocale } from '@/lib/format-utils';
import type { CafeLoyaltyRuleSummary } from '@/types/api';
import type { CafeStatus, CreateCafePayload, UpdateCafePayload } from '@/types/dashboard';

export interface CreateCafeFormValues {
  name: string;
  description: string;
  logoUrl: string;
  amountPerPoint: string;
  minRedeemPoints: string;
  currency: string;
}

export interface EditCafeFormValues {
  name: string;
  description: string;
  logoUrl: string;
  status: CafeStatus;
}

export type CafeFormFieldErrors = Partial<
  Record<
    'name' | 'description' | 'logoUrl' | 'amountPerPoint' | 'minRedeemPoints' | 'currency' | 'status',
    string
  >
>;

export const VALID_CAFE_STATUSES: readonly CafeStatus[] = [
  'ACTIVE',
  'INACTIVE',
  'SUSPENDED',
];

const DECIMAL_MONEY_REGEX = /^\d+(?:\.\d{1,2})?$/;
const POSITIVE_INT_REGEX = /^\d+$/;
const ISO_CURRENCY_REGEX = /^[A-Z]{3}$/;
const MIN_AMOUNT_PER_POINT_MINOR = BigInt(100); // 1.00
const MAX_AMOUNT_PER_POINT_MINOR = BigInt('9999999999'); // 99999999.99 (Decimal(10, 2))

export function isValidHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Exact decimal-safe validation for `amountPerPoint` (`1.00`..`99999999.99`, max 2
 * decimal places) matching PostgreSQL `Decimal(10, 2)` without using JS `Number`.
 */
export function parseDecimalAmountPerPoint(raw: string): {
  valid: boolean;
  decimalValue?: string;
} {
  const trimmed = raw.trim();
  if (!DECIMAL_MONEY_REGEX.test(trimmed)) {
    return { valid: false };
  }

  const [intPart, rawFrac = ''] = trimmed.split('.');
  const fracPart = rawFrac.padEnd(2, '0');
  try {
    const minor = BigInt(intPart) * BigInt(100) + BigInt(fracPart);
    if (minor < MIN_AMOUNT_PER_POINT_MINOR || minor > MAX_AMOUNT_PER_POINT_MINOR) {
      return { valid: false };
    }
  } catch {
    return { valid: false };
  }

  // Normalize leading zeros in integer part while preserving exact fractional digits
  const normalizedInt = intPart.replace(/^0+(?=\d)/, '');
  const decimalValue =
    trimmed.includes('.') ? `${normalizedInt}.${rawFrac}` : normalizedInt;

  return { valid: true, decimalValue };
}

export function normalizeCurrencyInput(raw: string): string {
  return raw.trim().toUpperCase();
}

export function validateCreateCafeForm(
  values: CreateCafeFormValues,
  t: (ar: string, en: string) => string,
): { payload: CreateCafePayload | null; errors: CafeFormFieldErrors } {
  const errors: CafeFormFieldErrors = {};

  const trimmedName = values.name.trim();
  if (!trimmedName) {
    errors.name = t('اسم الكافيه مطلوب.', 'Cafe name is required.');
  }

  const trimmedDescription = values.description.trim();

  const trimmedLogoUrl = values.logoUrl.trim();
  if (trimmedLogoUrl && !isValidHttpUrl(trimmedLogoUrl)) {
    errors.logoUrl = t(
      'يرجى إدخال رابط صحيح يبدأ بـ http:// أو https://.',
      'Please enter a valid URL starting with http:// or https://.',
    );
  }

  let parsedAmountPerPoint: string | undefined;
  const trimmedAmount = values.amountPerPoint.trim();
  if (trimmedAmount) {
    const result = parseDecimalAmountPerPoint(trimmedAmount);
    if (!result.valid || result.decimalValue === undefined) {
      errors.amountPerPoint = t(
        'يجب أن يكون المبلغ لكل نقطة بين 1.00 و 99999999.99 وبحد أقصى منزلتين عشريتين.',
        'Amount per point must be between 1.00 and 99999999.99 (up to 2 decimal places).',
      );
    } else {
      parsedAmountPerPoint = result.decimalValue;
    }
  }

  let parsedMinRedeemPoints: number | undefined;
  const trimmedMinPoints = values.minRedeemPoints.trim();
  if (trimmedMinPoints) {
    if (!POSITIVE_INT_REGEX.test(trimmedMinPoints)) {
      errors.minRedeemPoints = t(
        'الحد الأدنى لنقاط الاستبدال يجب أن يكون عدداً صحيحاً لا يقل عن 1.',
        'Minimum redeem points must be a whole integer of at least 1.',
      );
    } else {
      const asInt = Number.parseInt(trimmedMinPoints, 10);
      if (!Number.isSafeInteger(asInt) || asInt < 1) {
        errors.minRedeemPoints = t(
          'الحد الأدنى لنقاط الاستبدال يجب أن يكون عدداً صحيحاً لا يقل عن 1.',
          'Minimum redeem points must be a whole integer of at least 1.',
        );
      } else {
        parsedMinRedeemPoints = asInt;
      }
    }
  }

  let normalizedCurrency: string | undefined;
  const rawCurrency = values.currency.trim();
  if (rawCurrency) {
    const upper = normalizeCurrencyInput(rawCurrency);
    if (!ISO_CURRENCY_REGEX.test(upper)) {
      errors.currency = t(
        'رمز العملة يجب أن يتكون من 3 أحرف إنجليزية (مثل EGP أو SAR أو USD).',
        'Currency must be a 3-letter ISO code (e.g., EGP, SAR, USD).',
      );
    } else {
      normalizedCurrency = upper;
    }
  }

  if (Object.keys(errors).length > 0) {
    return { payload: null, errors };
  }

  const payload: CreateCafePayload = {
    name: trimmedName,
  };
  if (trimmedDescription) {
    payload.description = trimmedDescription;
  }
  if (trimmedLogoUrl) {
    payload.logoUrl = trimmedLogoUrl;
  }
  if (parsedAmountPerPoint !== undefined) {
    payload.amountPerPoint = parsedAmountPerPoint;
  }
  if (parsedMinRedeemPoints !== undefined) {
    payload.minRedeemPoints = parsedMinRedeemPoints;
  }
  if (normalizedCurrency !== undefined) {
    payload.currency = normalizedCurrency;
  }

  return { payload, errors: {} };
}

export function validateUpdateCafeForm(
  values: EditCafeFormValues,
  options: { allowStatus: boolean },
  t: (ar: string, en: string) => string,
): { payload: UpdateCafePayload | null; errors: CafeFormFieldErrors } {
  const errors: CafeFormFieldErrors = {};

  const trimmedName = values.name.trim();
  if (!trimmedName) {
    errors.name = t('اسم الكافيه مطلوب.', 'Cafe name is required.');
  }

  const trimmedDescription = values.description.trim();

  const trimmedLogoUrl = values.logoUrl.trim();
  if (trimmedLogoUrl && !isValidHttpUrl(trimmedLogoUrl)) {
    errors.logoUrl = t(
      'يرجى إدخال رابط صحيح يبدأ بـ http:// أو https://.',
      'Please enter a valid URL starting with http:// or https://.',
    );
  }

  if (options.allowStatus && !VALID_CAFE_STATUSES.includes(values.status)) {
    errors.status = t('حالة الكافيه غير صالحة.', 'Invalid cafe status.');
  }

  if (Object.keys(errors).length > 0) {
    return { payload: null, errors };
  }

  const payload: UpdateCafePayload = {
    name: trimmedName,
    description: trimmedDescription,
  };

  if (trimmedLogoUrl) {
    payload.logoUrl = trimmedLogoUrl;
  }

  if (options.allowStatus) {
    payload.status = values.status;
  }

  return { payload, errors: {} };
}

export function formatLoyaltyRuleSummary(
  rule: CafeLoyaltyRuleSummary | null | undefined,
  locale: AppLocale,
): string | null {
  if (!rule) return null;
  const amountStr =
    typeof rule.amountPerPoint === 'number'
      ? String(rule.amountPerPoint)
      : rule.amountPerPoint;
  const formattedAmount = formatMonetaryAmount(amountStr, rule.currency);
  const formattedMinPoints = formatIntegerCount(rule.minRedeemPoints, locale);
  return locale === 'ar'
    ? `نقطة لكل ${formattedAmount} · الحد الأدنى للاستبدال: ${formattedMinPoints}`
    : `1 pt / ${formattedAmount} · Min redeem: ${formattedMinPoints} pts`;
}
