import { BadRequestException } from '@nestjs/common';

export type AnalyticsPeriod = 'daily' | 'weekly' | 'monthly' | 'custom';
export type AnalyticsGranularity = 'day' | 'week' | 'month';

export const MAX_ANALYTICS_RANGE_DAYS = 366;
const ISO_DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const ISO_TIMESTAMP =
  /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})?$/;

export interface ResolvedFilterDateRange {
  timezone: string;
  /** Prisma-compatible DateTimeFilter (half-open [gte, lt) for date-only `to`, inclusive lte for timestamps) */
  filter: {
    gte?: Date;
    lt?: Date;
    lte?: Date;
  };
  startUtc?: Date;
  endUtc?: Date;
  endExclusive: boolean;
}

export interface ResolvedDateRange {
  period: AnalyticsPeriod;
  granularity: AnalyticsGranularity;
  timezone: string;
  /** Inclusive lower bound in UTC */
  startUtc: Date;
  /** Exclusive upper bound in UTC (half-open interval [startUtc, endUtc)) */
  endUtc: Date;
  /** Inclusive calendar start date in requested timezone (YYYY-MM-DD) */
  fromDate: string;
  /** Inclusive calendar end date in requested timezone (YYYY-MM-DD) */
  toDate: string;
}

export function validateTimezone(tz?: string): string {
  const timezone = (tz ?? 'UTC').trim() || 'UTC';
  if (timezone.length > 64 || !/^[A-Za-z0-9_/+:-]+$/.test(timezone)) {
    throw new BadRequestException(`Invalid IANA timezone: ${timezone}`);
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone }).format(new Date());
  } catch {
    throw new BadRequestException(`Invalid IANA timezone: ${timezone}`);
  }
  return timezone;
}

/**
 * Formats a UTC Date as YYYY-MM-DD in the given IANA timezone.
 */
export function formatDateInTimezone(date: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  const day = parts.find((p) => p.type === 'day')?.value;
  return `${year}-${month}-${day}`;
}

/**
 * Computes the UTC instant corresponding to 00:00:00.000 of YYYY-MM-DD in the given IANA timezone.
 * Uses iterative offset refinement so DST transitions are handled accurately.
 */
export function localMidnightToUtc(dateStr: string, timezone: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d || m < 1 || m > 12 || d < 1 || d > 31) {
    throw new BadRequestException(`Invalid calendar date: ${dateStr}`);
  }
  const verify = new Date(Date.UTC(y, m - 1, d));
  if (
    verify.getUTCFullYear() !== y ||
    verify.getUTCMonth() !== m - 1 ||
    verify.getUTCDate() !== d
  ) {
    throw new BadRequestException(`Invalid calendar date: ${dateStr}`);
  }

  if (timezone === 'UTC' || timezone === 'Etc/UTC') {
    return verify;
  }

  let guess = verify.getTime();
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  for (let i = 0; i < 3; i++) {
    const parts = fmt.formatToParts(new Date(guess));
    const py = Number(parts.find((p) => p.type === 'year')?.value);
    const pm = Number(parts.find((p) => p.type === 'month')?.value);
    const pd = Number(parts.find((p) => p.type === 'day')?.value);
    const rawHour = Number(parts.find((p) => p.type === 'hour')?.value);
    const ph = rawHour === 24 ? 0 : rawHour;
    const pmin = Number(parts.find((p) => p.type === 'minute')?.value);
    const psec = Number(parts.find((p) => p.type === 'second')?.value);

    const renderedAsUtc = Date.UTC(py, pm - 1, pd, ph, pmin, psec);
    const targetAsUtc = Date.UTC(y, m - 1, d, 0, 0, 0);
    const diff = targetAsUtc - renderedAsUtc;
    if (diff === 0) break;
    guess += diff;
  }

  return new Date(guess);
}

export function addCalendarDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + days));
  const ny = next.getUTCFullYear();
  const nm = String(next.getUTCMonth() + 1).padStart(2, '0');
  const nd = String(next.getUTCDate()).padStart(2, '0');
  return `${ny}-${nm}-${nd}`;
}

export function diffCalendarDays(fromDate: string, toDate: string): number {
  const [fy, fm, fd] = fromDate.split('-').map(Number);
  const [ty, tm, td] = toDate.split('-').map(Number);
  const start = Date.UTC(fy, fm - 1, fd);
  const end = Date.UTC(ty, tm - 1, td);
  return Math.round((end - start) / 86_400_000);
}

function assertValidCalendarDate(dateStr: string): [number, number, number] {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d || m < 1 || m > 12 || d < 1 || d > 31) {
    throw new BadRequestException(`Invalid calendar date: ${dateStr}`);
  }
  const verify = new Date(Date.UTC(y, m - 1, d));
  if (
    verify.getUTCFullYear() !== y ||
    verify.getUTCMonth() !== m - 1 ||
    verify.getUTCDate() !== d
  ) {
    throw new BadRequestException(`Invalid calendar date: ${dateStr}`);
  }
  return [y, m, d];
}

function parseStrictIsoTimestamp(input: string): Date {
  const trimmed = input.trim();
  const match = ISO_TIMESTAMP.exec(trimmed);
  if (!match) {
    throw new BadRequestException(`Invalid date format: ${input}`);
  }
  assertValidCalendarDate(`${match[1]}-${match[2]}-${match[3]}`);
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new BadRequestException(`Invalid date format: ${input}`);
  }
  return parsed;
}

function normalizeDateInput(input: string, timezone: string): string {
  const trimmed = input.trim();
  if (ISO_DATE_ONLY.test(trimmed)) {
    assertValidCalendarDate(trimmed);
    return trimmed;
  }
  const parsed = parseStrictIsoTimestamp(trimmed);
  return formatDateInTimezone(parsed, timezone);
}

/**
 * Resolves optional `from` / `to` filter parameters (date-only YYYY-MM-DD or ISO-8601 timestamps)
 * into a validated UTC Prisma DateTimeFilter.
 *
 * - Date-only `from` resolves to local midnight [startUtc, ...).
 * - Date-only `to` resolves to next-day local midnight (..., endUtc) so the entire final day is included.
 * - Full ISO-8601 timestamps preserve exact instant bounds (gte / lte).
 * - Rejects malformed dates, invalid calendar dates, invalid timezones, reversed ranges, and excessive spans.
 */
export function resolveFilterDateRange(params: {
  from?: string;
  to?: string;
  timezone?: string;
  maxRangeDays?: number;
}): ResolvedFilterDateRange | null {
  const timezone = validateTimezone(params.timezone);
  const rawFrom = params.from?.trim();
  const rawTo = params.to?.trim();

  if (!rawFrom && !rawTo) {
    return null;
  }

  let startUtc: Date | undefined;
  let endUtc: Date | undefined;
  let endExclusive = false;
  let fromDateOnly: string | undefined;
  let toDateOnly: string | undefined;

  if (rawFrom) {
    if (ISO_DATE_ONLY.test(rawFrom)) {
      startUtc = localMidnightToUtc(rawFrom, timezone);
      fromDateOnly = rawFrom;
    } else {
      startUtc = parseStrictIsoTimestamp(rawFrom);
    }
  }

  if (rawTo) {
    if (ISO_DATE_ONLY.test(rawTo)) {
      // Validate calendar date before adding 1 day
      localMidnightToUtc(rawTo, timezone);
      endUtc = localMidnightToUtc(addCalendarDays(rawTo, 1), timezone);
      endExclusive = true;
      toDateOnly = rawTo;
    } else {
      endUtc = parseStrictIsoTimestamp(rawTo);
      endExclusive = false;
    }
  }

  const maxRangeDays = params.maxRangeDays ?? MAX_ANALYTICS_RANGE_DAYS;

  if (startUtc && endUtc) {
    if (fromDateOnly && toDateOnly) {
      const spanDays = diffCalendarDays(fromDateOnly, toDateOnly) + 1;
      if (spanDays <= 0) {
        throw new BadRequestException(
          '"from" date must be on or before "to" date',
        );
      }
      if (spanDays > maxRangeDays) {
        throw new BadRequestException(
          `Date range cannot exceed ${maxRangeDays} days (requested ${spanDays} days)`,
        );
      }
    } else {
      const invalidOrder = endExclusive
        ? startUtc.getTime() >= endUtc.getTime()
        : startUtc.getTime() > endUtc.getTime();
      if (invalidOrder) {
        throw new BadRequestException(
          '"from" date must be on or before "to" date',
        );
      }
      const spanMs = endUtc.getTime() - startUtc.getTime();
      if (spanMs > maxRangeDays * 86_400_000) {
        throw new BadRequestException(
          `Date range cannot exceed ${maxRangeDays} days`,
        );
      }
    }
  }

  const filter: { gte?: Date; lt?: Date; lte?: Date } = {};
  if (startUtc) {
    filter.gte = startUtc;
  }
  if (endUtc) {
    if (endExclusive) {
      filter.lt = endUtc;
    } else {
      filter.lte = endUtc;
    }
  }

  return {
    timezone,
    filter,
    startUtc,
    endUtc,
    endExclusive,
  };
}

/**
 * Resolves a dashboard/analytics date range into an exact half-open UTC interval [startUtc, endUtc)
 * aligned to calendar midnight in the requested IANA timezone.
 */
export function resolveAnalyticsDateRange(
  params: {
    period?: AnalyticsPeriod;
    from?: string;
    to?: string;
    timezone?: string;
  },
  now: Date = new Date(),
): ResolvedDateRange {
  const timezone = validateTimezone(params.timezone);
  const period: AnalyticsPeriod =
    params.period ?? (params.from || params.to ? 'custom' : 'daily');

  const todayLocal = formatDateInTimezone(now, timezone);

  let fromDate: string;
  let toDate: string;
  let granularity: AnalyticsGranularity;

  if (period === 'custom') {
    if (!params.from || !params.to) {
      throw new BadRequestException(
        'Both "from" and "to" query parameters are required for custom date ranges',
      );
    }
    fromDate = normalizeDateInput(params.from, timezone);
    toDate = normalizeDateInput(params.to, timezone);
  } else if (params.from && params.to) {
    fromDate = normalizeDateInput(params.from, timezone);
    toDate = normalizeDateInput(params.to, timezone);
  } else if (period === 'daily') {
    // Last 30 calendar days including today
    toDate = todayLocal;
    fromDate = addCalendarDays(todayLocal, -29);
  } else if (period === 'weekly') {
    // Last 12 weeks (84 days) including today
    toDate = todayLocal;
    fromDate = addCalendarDays(todayLocal, -83);
  } else {
    // monthly: last 12 months (~365 days) including today
    toDate = todayLocal;
    fromDate = addCalendarDays(todayLocal, -364);
  }

  const spanDays = diffCalendarDays(fromDate, toDate) + 1;
  if (spanDays <= 0) {
    throw new BadRequestException('"from" date must be on or before "to" date');
  }
  if (spanDays > MAX_ANALYTICS_RANGE_DAYS) {
    throw new BadRequestException(
      `Date range cannot exceed ${MAX_ANALYTICS_RANGE_DAYS} days (requested ${spanDays} days)`,
    );
  }

  if (period === 'daily') {
    granularity = 'day';
  } else if (period === 'weekly') {
    granularity = 'week';
  } else if (period === 'monthly') {
    granularity = 'month';
  } else {
    granularity = spanDays <= 62 ? 'day' : spanDays <= 180 ? 'week' : 'month';
  }

  const startUtc = localMidnightToUtc(fromDate, timezone);
  const endUtc = localMidnightToUtc(addCalendarDays(toDate, 1), timezone);

  return {
    period,
    granularity,
    timezone,
    startUtc,
    endUtc,
    fromDate,
    toDate,
  };
}
