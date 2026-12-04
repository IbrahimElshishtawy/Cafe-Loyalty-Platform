import { BadRequestException } from '@nestjs/common';
import {
  MAX_ANALYTICS_RANGE_DAYS,
  localMidnightToUtc,
  resolveAnalyticsDateRange,
  resolveFilterDateRange,
  validateTimezone,
} from './date-range.util';

describe('DateRangeUtil', () => {
  it('validates IANA timezones and rejects invalid values', () => {
    expect(validateTimezone('UTC')).toBe('UTC');
    expect(validateTimezone('Africa/Cairo')).toBe('Africa/Cairo');
    expect(validateTimezone(undefined)).toBe('UTC');
    expect(() => validateTimezone('Invalid/Zone')).toThrow(BadRequestException);
    expect(() => validateTimezone("UTC'; DROP TABLE users;--")).toThrow(
      BadRequestException,
    );
  });

  it('produces exact half-open [startUtc, endUtc) boundaries with zero overlap between adjacent days', () => {
    const day1 = resolveAnalyticsDateRange({
      period: 'custom',
      from: '2026-06-10',
      to: '2026-06-10',
      timezone: 'UTC',
    });
    const day2 = resolveAnalyticsDateRange({
      period: 'custom',
      from: '2026-06-11',
      to: '2026-06-11',
      timezone: 'UTC',
    });

    expect(day1.startUtc.toISOString()).toBe('2026-06-10T00:00:00.000Z');
    expect(day1.endUtc.toISOString()).toBe('2026-06-11T00:00:00.000Z');
    expect(day1.endUtc.getTime()).toBe(day2.startUtc.getTime());
  });

  it('converts local midnight accurately for non-UTC timezone (UTC+2 / UTC+3)', () => {
    // January in Africa/Cairo is UTC+2 (no DST)
    const cairoMidnight = localMidnightToUtc('2026-01-15', 'Africa/Cairo');
    expect(cairoMidnight.toISOString()).toBe('2026-01-14T22:00:00.000Z');
  });

  it('supports daily, weekly, and monthly defaults', () => {
    const fixedNow = new Date('2026-12-04T12:00:00.000Z');

    const daily = resolveAnalyticsDateRange({ period: 'daily' }, fixedNow);
    expect(daily.granularity).toBe('day');
    expect(daily.fromDate).toBe('2026-11-05');
    expect(daily.toDate).toBe('2026-12-04');

    const weekly = resolveAnalyticsDateRange({ period: 'weekly' }, fixedNow);
    expect(weekly.granularity).toBe('week');
    expect(weekly.toDate).toBe('2026-12-04');

    const monthly = resolveAnalyticsDateRange({ period: 'monthly' }, fixedNow);
    expect(monthly.granularity).toBe('month');
    expect(monthly.toDate).toBe('2026-12-04');
  });

  it('rejects reversed ranges, missing custom bounds, and ranges exceeding max days', () => {
    expect(() =>
      resolveAnalyticsDateRange({ period: 'custom', from: '2026-05-01' }),
    ).toThrow(BadRequestException);

    expect(() =>
      resolveAnalyticsDateRange({
        period: 'custom',
        from: '2026-06-10',
        to: '2026-06-05',
      }),
    ).toThrow(BadRequestException);

    expect(() =>
      resolveAnalyticsDateRange({
        period: 'custom',
        from: '2025-01-01',
        to: '2026-12-31',
      }),
    ).toThrow(`Date range cannot exceed ${MAX_ANALYTICS_RANGE_DAYS} days`);
  });

  describe('resolveFilterDateRange (A5-003)', () => {
    it('returns null when neither from nor to is provided (while still validating timezone)', () => {
      expect(resolveFilterDateRange({})).toBeNull();
      expect(resolveFilterDateRange({ timezone: 'Africa/Cairo' })).toBeNull();
      expect(() =>
        resolveFilterDateRange({ timezone: 'Invalid/Zone' }),
      ).toThrow(BadRequestException);
    });

    it('uses half-open [startUtc, nextDayMidnightUtc) for date-only bounds in UTC', () => {
      const res = resolveFilterDateRange({
        from: '2026-01-15',
        to: '2026-01-15',
        timezone: 'UTC',
      });
      expect(res).not.toBeNull();
      expect(res!.endExclusive).toBe(true);
      expect(res!.filter.gte?.toISOString()).toBe('2026-01-15T00:00:00.000Z');
      expect(res!.filter.lt?.toISOString()).toBe('2026-01-16T00:00:00.000Z');
      expect(res!.filter.lte).toBeUndefined();
    });

    it('converts date-only bounds accurately for Africa/Cairo (UTC+2 in January)', () => {
      const res = resolveFilterDateRange({
        from: '2026-01-15',
        to: '2026-01-15',
        timezone: 'Africa/Cairo',
      });
      expect(res!.filter.gte?.toISOString()).toBe('2026-01-14T22:00:00.000Z');
      expect(res!.filter.lt?.toISOString()).toBe('2026-01-15T22:00:00.000Z');
    });

    it('preserves exact inclusive lte for full ISO-8601 timestamps', () => {
      const res = resolveFilterDateRange({
        from: '2026-01-15T08:00:00.000Z',
        to: '2026-01-15T18:30:00.000Z',
      });
      expect(res!.endExclusive).toBe(false);
      expect(res!.filter.gte?.toISOString()).toBe('2026-01-15T08:00:00.000Z');
      expect(res!.filter.lte?.toISOString()).toBe('2026-01-15T18:30:00.000Z');
      expect(res!.filter.lt).toBeUndefined();
    });

    it('rejects malformed dates, impossible calendar dates, reversed ranges, and excessive spans', () => {
      expect(() =>
        resolveFilterDateRange({ from: 'not-a-date' }),
      ).toThrow(BadRequestException);

      expect(() =>
        resolveFilterDateRange({ from: '2026-02-30' }),
      ).toThrow(BadRequestException);

      expect(() =>
        resolveFilterDateRange({ to: '2026-02-30T10:00:00Z' }),
      ).toThrow(BadRequestException);

      expect(() =>
        resolveFilterDateRange({ from: '2026-01-20', to: '2026-01-15' }),
      ).toThrow(BadRequestException);

      expect(() =>
        resolveFilterDateRange({ from: '2025-01-01', to: '2026-12-31' }),
      ).toThrow(BadRequestException);
    });
  });
});
