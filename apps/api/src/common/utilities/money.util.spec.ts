import { Prisma } from '@prisma/client';
import {
  calculateIntegerPoints,
  formatMoney,
  fromMinorUnits,
  toMinorUnits,
} from './money.util';

describe('money.util (decimal-safe arithmetic)', () => {
  it('converts decimal strings to exact minor units without floating-point drift', () => {
    const a = toMinorUnits('0.10');
    const b = toMinorUnits('0.20');
    expect(fromMinorUnits(a + b)).toBe('0.30');
    expect(fromMinorUnits(toMinorUnits('1234.56'))).toBe('1234.56');
    expect(fromMinorUnits(toMinorUnits('-45.5'))).toBe('-45.50');
  });

  it('rejects invalid monetary strings and >2 decimal places', () => {
    expect(() => toMinorUnits('abc')).toThrow();
    expect(() => toMinorUnits('12.34.56')).toThrow();
    expect(() => toMinorUnits('10.999')).toThrow();
    expect(() => toMinorUnits('0.001')).toThrow();
  });

  it('calculates points with FLOOR, ROUND, and CEIL policies accurately', () => {
    // 155 EGP / 10 EGP per point = 15.5
    const net = toMinorUnits('155.00');
    const unit = toMinorUnits('10.00');

    expect(calculateIntegerPoints(net, unit, 1n, 'FLOOR')).toBe(15);
    expect(calculateIntegerPoints(net, unit, 1n, 'ROUND')).toBe(16);
    expect(calculateIntegerPoints(net, unit, 1n, 'CEIL')).toBe(16);

    // 154 EGP / 10 EGP = 15.4
    const netLow = toMinorUnits('154.00');
    expect(calculateIntegerPoints(netLow, unit, 1n, 'FLOOR')).toBe(15);
    expect(calculateIntegerPoints(netLow, unit, 1n, 'ROUND')).toBe(15);
    expect(calculateIntegerPoints(netLow, unit, 1n, 'CEIL')).toBe(16);
  });

  describe('A5-002 exact financial analytics', () => {
    it('handles two-decimal values and sums that expose IEEE-754 floating-point drift', () => {
      // 0.1 + 0.2 === 0.30000000000000004 in IEEE-754 float
      const sum1 = toMinorUnits('0.10') + toMinorUnits('0.20');
      expect(sum1).toBe(30n);
      expect(fromMinorUnits(sum1)).toBe('0.30');

      // 19.99 * 3 === 59.970000000000006 in float
      const sum2 =
        toMinorUnits('19.99') + toMinorUnits('19.99') + toMinorUnits('19.99');
      expect(sum2).toBe(5997n);
      expect(fromMinorUnits(sum2)).toBe('59.97');

      // 100.14 + 200.28 + 300.42
      const sum3 =
        toMinorUnits(new Prisma.Decimal('100.14')) +
        toMinorUnits(new Prisma.Decimal('200.28')) +
        toMinorUnits(new Prisma.Decimal('300.42'));
      expect(sum3).toBe(60084n);
      expect(fromMinorUnits(sum3)).toBe('600.84');
    });

    it('preserves exact precision for large monetary values beyond Number.MAX_SAFE_INTEGER cents', () => {
      const large1 = toMinorUnits('999999999999999.99');
      const large2 = toMinorUnits('0.01');
      const total = large1 + large2;
      expect(total).toBe(100000000000000000n);
      expect(fromMinorUnits(total)).toBe('1000000000000000.00');
      expect(formatMoney(new Prisma.Decimal('999999999999999.99'))).toBe(
        '999999999999999.99',
      );
    });

    it('handles zero, null, undefined, and negative adjustments accurately', () => {
      expect(formatMoney(null)).toBe('0.00');
      expect(formatMoney(undefined)).toBe('0.00');
      expect(formatMoney(0)).toBe('0.00');
      expect(formatMoney('0')).toBe('0.00');
      expect(formatMoney(new Prisma.Decimal('0.00'))).toBe('0.00');

      expect(toMinorUnits('-12.50')).toBe(-1250n);
      expect(fromMinorUnits(-1250n)).toBe('-12.50');
      expect(formatMoney('-0.05')).toBe('-0.05');

      const net = toMinorUnits('100.00') + toMinorUnits('-33.33');
      expect(net).toBe(6667n);
      expect(fromMinorUnits(net)).toBe('66.67');
    });

    it('serializes formatted monetary values safely to JSON without BigInt errors', () => {
      const payload = {
        totalRevenue: fromMinorUnits(toMinorUnits('12345678901234.56')),
        totalRefundedAmount: formatMoney(new Prisma.Decimal('45.10')),
      };
      expect(JSON.parse(JSON.stringify(payload))).toEqual({
        totalRevenue: '12345678901234.56',
        totalRefundedAmount: '45.10',
      });
    });
  });
});
