export type AppLocale = 'ar' | 'en';

const DECIMAL_AMOUNT_PATTERN = /^(-?)(\d+)(?:\.(\d+))?$/;

/**
 * Formats a decimal monetary string and its explicit ISO currency code
 * WITHOUT performing any floating-point arithmetic or currency conversion.
 */
export function formatMonetaryAmount(
  amount: string | null | undefined,
  currency: string | null | undefined,
): string {
  const safeCurrency =
    typeof currency === 'string' && currency.trim().length > 0
      ? currency.trim().toUpperCase()
      : null;

  if (typeof amount !== 'string') {
    return safeCurrency ? `— ${safeCurrency}` : '—';
  }

  const trimmed = amount.trim();
  const match = DECIMAL_AMOUNT_PATTERN.exec(trimmed);
  if (!match) {
    return safeCurrency ? `${trimmed} ${safeCurrency}` : trimmed || '—';
  }

  const [, sign, rawInt, rawFrac] = match;
  // Normalize leading zeros while keeping at least one digit
  const normalizedInt = rawInt.replace(/^0+(?=\d)/, '');
  const groupedInt = normalizedInt.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const formattedNumber =
    rawFrac !== undefined ? `${sign}${groupedInt}.${rawFrac}` : `${sign}${groupedInt}`;

  return safeCurrency ? `${formattedNumber} ${safeCurrency}` : formattedNumber;
}

/**
 * Formats integer counts cleanly without floating-point drift.
 */
export function formatIntegerCount(value: number, locale: AppLocale): string {
  if (!Number.isFinite(value)) return '0';
  return new Intl.NumberFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US', {
    maximumFractionDigits: 0,
  }).format(Math.trunc(value));
}

/**
 * Safely formats an ISO timestamp string for display.
 * Returns null if the timestamp is missing or invalid.
 */
export function formatTimestamp(
  isoString: string | null | undefined,
  locale: AppLocale,
): string | null {
  if (!isoString || typeof isoString !== 'string') return null;
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) return null;

  return new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(parsed);
}

/**
 * Explicit allowlist of safe, non-sensitive activity metadata keys.
 * Arbitrary or nested raw metadata JSON is NEVER rendered.
 */
const ALLOWED_ACTIVITY_METADATA_KEYS = new Set<string>([
  'cafeName',
  'branchName',
  'status',
  'previousStatus',
  'newStatus',
  'currency',
  'points',
  'role',
  'reason',
]);

export interface SafeActivityMetadataEntry {
  key: string;
  labelAr: string;
  labelEn: string;
  value: string;
}

const METADATA_LABELS: Record<string, { ar: string; en: string }> = {
  cafeName: { ar: 'الكافيه', en: 'Cafe' },
  branchName: { ar: 'الفرع', en: 'Branch' },
  status: { ar: 'الحالة', en: 'Status' },
  previousStatus: { ar: 'الحالة السابقة', en: 'Previous Status' },
  newStatus: { ar: 'الحالة الجديدة', en: 'New Status' },
  currency: { ar: 'العملة', en: 'Currency' },
  points: { ar: 'النقاط', en: 'Points' },
  role: { ar: 'الدور', en: 'Role' },
  reason: { ar: 'السبب', en: 'Reason' },
};

/**
 * Filters optional activity metadata through a strict allowlist of scalar fields.
 */
export function extractAllowedActivityMetadata(
  metadata: unknown,
): SafeActivityMetadataEntry[] {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return [];
  }

  const entries: SafeActivityMetadataEntry[] = [];
  for (const [key, rawValue] of Object.entries(
    metadata as Record<string, unknown>,
  )) {
    if (!ALLOWED_ACTIVITY_METADATA_KEYS.has(key)) continue;
    if (
      typeof rawValue !== 'string' &&
      typeof rawValue !== 'number' &&
      typeof rawValue !== 'boolean'
    ) {
      continue;
    }

    const stringVal = String(rawValue).trim();
    if (!stringVal) continue;

    const labels = METADATA_LABELS[key] ?? { ar: key, en: key };
    entries.push({
      key,
      labelAr: labels.ar,
      labelEn: labels.en,
      value: stringVal,
    });
  }

  return entries;
}

const ACTION_LABELS: Record<string, { ar: string; en: string }> = {
  CAFE_CREATED: { ar: 'إنشاء كافيه', en: 'Cafe Created' },
  CAFE_UPDATED: { ar: 'تحديث كافيه', en: 'Cafe Updated' },
  BRANCH_CREATED: { ar: 'إنشاء فرع', en: 'Branch Created' },
  BRANCH_UPDATED: { ar: 'تحديث فرع', en: 'Branch Updated' },
  PURCHASE_CREATED: { ar: 'تسجيل عملية شراء', en: 'Purchase Recorded' },
  PURCHASE_REFUNDED: { ar: 'استرداد عملية شراء', en: 'Purchase Refunded' },
  REWARD_CREATED: { ar: 'إنشاء مكافأة', en: 'Reward Created' },
  REWARD_UPDATED: { ar: 'تحديث مكافأة', en: 'Reward Updated' },
  REWARD_REDEEMED: { ar: 'استبدال مكافأة', en: 'Reward Redeemed' },
  LOYALTY_PROGRAM_CREATED: {
    ar: 'إنشاء برنامج ولاء',
    en: 'Loyalty Program Created',
  },
  LOYALTY_PROGRAM_UPDATED: {
    ar: 'تحديث برنامج ولاء',
    en: 'Loyalty Program Updated',
  },
  STAFF_INVITED: { ar: 'دعوة موظف', en: 'Staff Invited' },
  STAFF_ROLE_UPDATED: { ar: 'تحديث دور موظف', en: 'Staff Role Updated' },
};

export function formatActivityActionLabel(
  action: string | null | undefined,
  locale: AppLocale,
): string {
  if (!action || typeof action !== 'string' || !action.trim()) {
    return locale === 'ar' ? 'نشاط' : 'Activity';
  }
  const normalized = action.trim().toUpperCase();
  const mapped = ACTION_LABELS[normalized];
  if (mapped) {
    return locale === 'ar' ? mapped.ar : mapped.en;
  }
  return action.replace(/_/g, ' ');
}
