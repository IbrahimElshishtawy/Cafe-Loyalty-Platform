import { Prisma } from '@prisma/client';

/**
 * Decimal-safe monetary arithmetic using exact integer minor units (1 unit = 100 minor units).
 * Avoids IEEE-754 floating-point drift in all financial and loyalty calculations.
 */
const SCALE = 100n;

export function toMinorUnits(value: string | number | Prisma.Decimal): bigint {
  const str =
    value instanceof Prisma.Decimal ? value.toFixed(2) : String(value).trim();

  if (!/^-?\d+(\.\d{1,2})?$/.test(str)) {
    throw new Error(
      `Invalid monetary amount (up to 2 decimal places allowed): ${str}`,
    );
  }

  const negative = str.startsWith('-');
  const unsigned = negative ? str.slice(1) : str;
  const [wholePart, rawFrac = ''] = unsigned.split('.');

  const fracPart = rawFrac.padEnd(2, '0');
  const minor = BigInt(wholePart) * SCALE + BigInt(fracPart);
  return negative ? -minor : minor;
}

export function fromMinorUnits(minor: bigint): string {
  const negative = minor < 0n;
  const abs = negative ? -minor : minor;
  const whole = abs / SCALE;
  const frac = (abs % SCALE).toString().padStart(2, '0');
  return `${negative ? '-' : ''}${whole.toString()}.${frac}`;
}

export function formatMoney(
  value: Prisma.Decimal | number | string | null | undefined,
): string {
  if (value === null || value === undefined) return '0.00';
  return fromMinorUnits(toMinorUnits(value));
}

export function toPrismaDecimal(minor: bigint): Prisma.Decimal {
  return new Prisma.Decimal(fromMinorUnits(minor));
}

export type RoundingPolicy = 'FLOOR' | 'ROUND' | 'CEIL';

/**
 * Exact integer division for points calculation:
 *   points = (netEligibleMinor * pointsPerUnit) / amountPerPointMinor
 * with configurable FLOOR, ROUND (half-up), or CEIL rounding.
 */
export function calculateIntegerPoints(
  netEligibleMinor: bigint,
  amountPerPointMinor: bigint,
  pointsPerUnit: bigint = 1n,
  rounding: RoundingPolicy = 'FLOOR',
): number {
  if (amountPerPointMinor <= 0n || netEligibleMinor <= 0n || pointsPerUnit <= 0n) {
    return 0;
  }

  const numerator = netEligibleMinor * pointsPerUnit;
  const quotient = numerator / amountPerPointMinor;
  const remainder = numerator % amountPerPointMinor;

  if (remainder === 0n) {
    return Number(quotient);
  }

  if (rounding === 'CEIL') {
    return Number(quotient + 1n);
  }

  if (rounding === 'ROUND') {
    // Half-up: 2 * remainder >= denominator
    return Number(remainder * 2n >= amountPerPointMinor ? quotient + 1n : quotient);
  }

  return Number(quotient);
}
