import {
  calculateIntegerPoints,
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
});
