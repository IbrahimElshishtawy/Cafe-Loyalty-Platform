import { BadRequestException } from '@nestjs/common';
import { LoyaltyProgramType } from '@prisma/client';
import {
  RoundingPolicy,
  fromMinorUnits,
  toMinorUnits,
} from '../../common/utilities/money.util';

export interface PointsProgramConfig {
  amountPerPoint: string;
  pointsPerUnit: number;
  pointsPerVisit?: number;
  minPurchaseAmount: string;
  roundingPolicy: RoundingPolicy;
  pointsExpiryDays: number | null;
  minRedeemPoints: number;
  maxRedeemPointsPerPurchase: number | null;
  currency: string;
}

export interface VisitsProgramConfig {
  requiredQualifyingPurchases: number;
  minPurchaseAmount: string;
  onePurchaseCountsAsOneVisit: boolean;
  allowQrVisitWithoutPurchase: boolean;
  resetPolicy: 'RESET_ON_REDEEM' | 'CONTINUOUS';
  currency: string;
}

export interface SpendingProgramConfig {
  spendingThreshold: string;
  minPurchaseAmount: string;
  resetPolicy: 'DEDUCT_THRESHOLD' | 'CUMULATIVE';
  currency: string;
}

export type LoyaltyProgramConfig =
  | PointsProgramConfig
  | VisitsProgramConfig
  | SpendingProgramConfig;

function parsePositiveMoney(value: unknown, fieldName: string): string {
  if (value === undefined || value === null || value === '') {
    throw new BadRequestException(`${fieldName} is required`);
  }
  let minor: bigint;
  try {
    minor = toMinorUnits(value as string | number);
  } catch {
    throw new BadRequestException(`${fieldName} must be a valid decimal amount`);
  }
  if (minor <= 0n) {
    throw new BadRequestException(`${fieldName} must be greater than 0`);
  }
  return fromMinorUnits(minor);
}

function parseNonNegativeMoney(
  value: unknown,
  fieldName: string,
  defaultValue = '0.00',
): string {
  if (value === undefined || value === null || value === '') {
    return defaultValue;
  }
  let minor: bigint;
  try {
    minor = toMinorUnits(value as string | number);
  } catch {
    throw new BadRequestException(`${fieldName} must be a valid decimal amount`);
  }
  if (minor < 0n) {
    throw new BadRequestException(`${fieldName} must be >= 0`);
  }
  return fromMinorUnits(minor);
}

export function validateProgramConfiguration(
  type: LoyaltyProgramType,
  raw: unknown,
): LoyaltyProgramConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new BadRequestException('configuration must be a valid JSON object');
  }
  const cfg = raw as Record<string, unknown>;
  const currency =
    typeof cfg.currency === 'string' && cfg.currency.trim().length > 0
      ? cfg.currency.trim().toUpperCase()
      : 'EGP';

  if (type === LoyaltyProgramType.POINTS_BASED) {
    const amountPerPoint = parsePositiveMoney(
      cfg.amountPerPoint,
      'configuration.amountPerPoint',
    );
    const pointsPerUnit =
      cfg.pointsPerUnit !== undefined ? Number(cfg.pointsPerUnit) : 1;
    if (!Number.isInteger(pointsPerUnit) || pointsPerUnit < 1) {
      throw new BadRequestException(
        'configuration.pointsPerUnit must be an integer >= 1',
      );
    }

    const minPurchaseAmount = parseNonNegativeMoney(
      cfg.minPurchaseAmount,
      'configuration.minPurchaseAmount',
    );

    const roundingPolicy = (cfg.roundingPolicy ?? 'FLOOR') as RoundingPolicy;
    if (!['FLOOR', 'ROUND', 'CEIL'].includes(roundingPolicy)) {
      throw new BadRequestException(
        'configuration.roundingPolicy must be FLOOR, ROUND, or CEIL',
      );
    }

    let pointsExpiryDays: number | null = null;
    if (cfg.pointsExpiryDays !== undefined && cfg.pointsExpiryDays !== null) {
      const days = Number(cfg.pointsExpiryDays);
      if (!Number.isInteger(days) || days < 1) {
        throw new BadRequestException(
          'configuration.pointsExpiryDays must be an integer >= 1 or null',
        );
      }
      pointsExpiryDays = days;
    }

    const minRedeemPoints =
      cfg.minRedeemPoints !== undefined ? Number(cfg.minRedeemPoints) : 0;
    if (!Number.isInteger(minRedeemPoints) || minRedeemPoints < 0) {
      throw new BadRequestException(
        'configuration.minRedeemPoints must be an integer >= 0',
      );
    }

    let maxRedeemPointsPerPurchase: number | null = null;
    if (
      cfg.maxRedeemPointsPerPurchase !== undefined &&
      cfg.maxRedeemPointsPerPurchase !== null
    ) {
      const maxPts = Number(cfg.maxRedeemPointsPerPurchase);
      if (!Number.isInteger(maxPts) || maxPts < 1) {
        throw new BadRequestException(
          'configuration.maxRedeemPointsPerPurchase must be an integer >= 1 or null',
        );
      }
      maxRedeemPointsPerPurchase = maxPts;
    }

    let pointsPerVisit: number | undefined;
    if (cfg.pointsPerVisit !== undefined && cfg.pointsPerVisit !== null) {
      const ppv = Number(cfg.pointsPerVisit);
      if (!Number.isInteger(ppv) || ppv < 1) {
        throw new BadRequestException(
          'configuration.pointsPerVisit must be an integer >= 1',
        );
      }
      pointsPerVisit = ppv;
    }

    return {
      amountPerPoint,
      pointsPerUnit,
      ...(pointsPerVisit !== undefined ? { pointsPerVisit } : {}),
      minPurchaseAmount,
      roundingPolicy,
      pointsExpiryDays,
      minRedeemPoints,
      maxRedeemPointsPerPurchase,
      currency,
    };
  }

  if (type === LoyaltyProgramType.VISITS_BASED) {
    const requiredQualifyingPurchases = Number(cfg.requiredQualifyingPurchases);
    if (
      !Number.isInteger(requiredQualifyingPurchases) ||
      requiredQualifyingPurchases < 1
    ) {
      throw new BadRequestException(
        'configuration.requiredQualifyingPurchases must be an integer >= 1',
      );
    }

    const minPurchaseAmount = parseNonNegativeMoney(
      cfg.minPurchaseAmount,
      'configuration.minPurchaseAmount',
    );
    const onePurchaseCountsAsOneVisit =
      cfg.onePurchaseCountsAsOneVisit !== undefined
        ? Boolean(cfg.onePurchaseCountsAsOneVisit)
        : true;
    const allowQrVisitWithoutPurchase =
      cfg.allowQrVisitWithoutPurchase !== undefined
        ? Boolean(cfg.allowQrVisitWithoutPurchase)
        : false;
    const resetPolicy = (cfg.resetPolicy ?? 'RESET_ON_REDEEM') as
      | 'RESET_ON_REDEEM'
      | 'CONTINUOUS';
    if (!['RESET_ON_REDEEM', 'CONTINUOUS'].includes(resetPolicy)) {
      throw new BadRequestException(
        'configuration.resetPolicy must be RESET_ON_REDEEM or CONTINUOUS',
      );
    }

    return {
      requiredQualifyingPurchases,
      minPurchaseAmount,
      onePurchaseCountsAsOneVisit,
      allowQrVisitWithoutPurchase,
      resetPolicy,
      currency,
    };
  }

  if (type === LoyaltyProgramType.SPENDING_BASED) {
    const spendingThreshold = parsePositiveMoney(
      cfg.spendingThreshold,
      'configuration.spendingThreshold',
    );
    const minPurchaseAmount = parseNonNegativeMoney(
      cfg.minPurchaseAmount,
      'configuration.minPurchaseAmount',
    );
    const resetPolicy = (cfg.resetPolicy ?? 'DEDUCT_THRESHOLD') as
      | 'DEDUCT_THRESHOLD'
      | 'CUMULATIVE';
    if (!['DEDUCT_THRESHOLD', 'CUMULATIVE'].includes(resetPolicy)) {
      throw new BadRequestException(
        'configuration.resetPolicy must be DEDUCT_THRESHOLD or CUMULATIVE',
      );
    }

    return {
      spendingThreshold,
      minPurchaseAmount,
      resetPolicy,
      currency,
    };
  }

  throw new BadRequestException(`Unsupported loyalty program type: ${type}`);
}
