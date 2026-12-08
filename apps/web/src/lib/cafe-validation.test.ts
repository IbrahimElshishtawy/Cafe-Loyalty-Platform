import { describe, expect, it } from 'vitest';
import {
  parseDecimalAmountPerPoint,
  validateCreateCafeForm,
} from './cafe-validation';

const t = (_ar: string, en: string) => en;

describe('AUD-6.2.4-M2 — Cafe Decimal(10, 2) Validation & Exact Serialization', () => {
  it.each([
    { raw: '1', expected: '1' },
    { raw: '1.00', expected: '1.00' },
    { raw: '99999999.99', expected: '99999999.99' },
    { raw: '0012.50', expected: '12.50' },
  ])('accepts valid decimal "$raw" -> "$expected"', ({ raw, expected }) => {
    const parsed = parseDecimalAmountPerPoint(raw);
    expect(parsed.valid).toBe(true);
    expect(parsed.decimalValue).toBe(expected);
  });

  it.each([
    '100000000',
    '99999999.999',
    '99999999999999999.99',
    '0',
    '0.00',
    '0.99',
    '-1',
    '-10.50',
    'abc',
    '10.',
    '.50',
    '1e5',
    '10,50',
  ])('rejects invalid decimal "$raw"', (raw) => {
    const parsed = parseDecimalAmountPerPoint(raw);
    expect(parsed.valid).toBe(false);
    expect(parsed.decimalValue).toBeUndefined();
  });

  it('preserves exact decimal string in serialized JSON request body', () => {
    const { payload, errors } = validateCreateCafeForm(
      {
        name: 'Precision Cafe',
        description: '',
        logoUrl: '',
        amountPerPoint: '99999999.99',
        minRedeemPoints: '50',
        currency: 'egp',
      },
      t,
    );

    expect(errors).toEqual({});
    expect(payload).toEqual({
      name: 'Precision Cafe',
      amountPerPoint: '99999999.99',
      minRedeemPoints: 50,
      currency: 'EGP',
    });

    const serialized = JSON.stringify(payload);
    expect(serialized).toContain('"amountPerPoint":"99999999.99"');
    expect(JSON.parse(serialized).amountPerPoint).toBe('99999999.99');
  });

  it('rejects out-of-range amountPerPoint in validateCreateCafeForm', () => {
    const { payload, errors } = validateCreateCafeForm(
      {
        name: 'Overflow Cafe',
        description: '',
        logoUrl: '',
        amountPerPoint: '100000000',
        minRedeemPoints: '',
        currency: '',
      },
      t,
    );

    expect(payload).toBeNull();
    expect(errors.amountPerPoint).toMatch(/99999999\.99/);
  });
});
