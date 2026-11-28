import { Injectable } from '@nestjs/common';
import { LoyaltyProgram, LoyaltyProgramType } from '@prisma/client';
import {
  calculateIntegerPoints,
  fromMinorUnits,
  toMinorUnits,
} from '../../common/utilities/money.util';
import {
  PointsProgramConfig,
  SpendingProgramConfig,
  VisitsProgramConfig,
  validateProgramConfiguration,
} from './loyalty-program.config';

export interface LoyaltyCalculationInput {
  netEligibleMinor: bigint;
  now?: Date;
}

export interface LoyaltyCalculationResult {
  programId: string;
  programType: LoyaltyProgramType;
  programVersion: number;
  eligible: boolean;
  reason: string | null;
  pointsEarned: number;
  visitsEarned: number;
  spendingEarnedMinor: bigint;
  pointsExpiresAt: Date | null;
  snapshot: Record<string, unknown>;
}

export interface LoyaltyProgramStrategy {
  readonly type: LoyaltyProgramType;
  calculate(
    program: Pick<LoyaltyProgram, 'id' | 'type' | 'version' | 'configuration'>,
    input: LoyaltyCalculationInput,
  ): LoyaltyCalculationResult;
}

class PointsBasedStrategy implements LoyaltyProgramStrategy {
  readonly type = LoyaltyProgramType.POINTS_BASED;

  calculate(
    program: Pick<LoyaltyProgram, 'id' | 'type' | 'version' | 'configuration'>,
    input: LoyaltyCalculationInput,
  ): LoyaltyCalculationResult {
    const config = validateProgramConfiguration(
      program.type,
      program.configuration,
    ) as PointsProgramConfig;
    const minMinor = toMinorUnits(config.minPurchaseAmount);
    const amountPerPointMinor = toMinorUnits(config.amountPerPoint);

    if (input.netEligibleMinor < minMinor) {
      return {
        programId: program.id,
        programType: program.type,
        programVersion: program.version,
        eligible: false,
        reason: `Net eligible amount (${fromMinorUnits(input.netEligibleMinor)}) is below minimum purchase amount (${config.minPurchaseAmount})`,
        pointsEarned: 0,
        visitsEarned: 0,
        spendingEarnedMinor: 0n,
        pointsExpiresAt: null,
        snapshot: {
          programType: program.type,
          programVersion: program.version,
          configuration: config,
          netEligibleAmount: fromMinorUnits(input.netEligibleMinor),
          eligible: false,
          pointsEarned: 0,
        },
      };
    }

    const pointsEarned = calculateIntegerPoints(
      input.netEligibleMinor,
      amountPerPointMinor,
      BigInt(config.pointsPerUnit),
      config.roundingPolicy,
    );

    const now = input.now ?? new Date();
    const pointsExpiresAt = config.pointsExpiryDays
      ? new Date(now.getTime() + config.pointsExpiryDays * 24 * 60 * 60 * 1000)
      : null;

    return {
      programId: program.id,
      programType: program.type,
      programVersion: program.version,
      eligible: pointsEarned > 0,
      reason:
        pointsEarned > 0
          ? null
          : 'Net eligible amount did not qualify for at least 1 point',
      pointsEarned,
      visitsEarned: 0,
      spendingEarnedMinor: 0n,
      pointsExpiresAt,
      snapshot: {
        programType: program.type,
        programVersion: program.version,
        configuration: config,
        netEligibleAmount: fromMinorUnits(input.netEligibleMinor),
        eligible: pointsEarned > 0,
        pointsEarned,
        pointsExpiresAt: pointsExpiresAt?.toISOString() ?? null,
      },
    };
  }
}

class VisitsBasedStrategy implements LoyaltyProgramStrategy {
  readonly type = LoyaltyProgramType.VISITS_BASED;

  calculate(
    program: Pick<LoyaltyProgram, 'id' | 'type' | 'version' | 'configuration'>,
    input: LoyaltyCalculationInput,
  ): LoyaltyCalculationResult {
    const config = validateProgramConfiguration(
      program.type,
      program.configuration,
    ) as VisitsProgramConfig;
    const minMinor = toMinorUnits(config.minPurchaseAmount);

    const eligible =
      config.onePurchaseCountsAsOneVisit && input.netEligibleMinor >= minMinor;
    const visitsEarned = eligible ? 1 : 0;

    return {
      programId: program.id,
      programType: program.type,
      programVersion: program.version,
      eligible,
      reason: eligible
        ? null
        : `Purchase did not meet minimum qualifying amount (${config.minPurchaseAmount})`,
      pointsEarned: 0,
      visitsEarned,
      spendingEarnedMinor: 0n,
      pointsExpiresAt: null,
      snapshot: {
        programType: program.type,
        programVersion: program.version,
        configuration: config,
        netEligibleAmount: fromMinorUnits(input.netEligibleMinor),
        eligible,
        visitsEarned,
      },
    };
  }
}

class SpendingBasedStrategy implements LoyaltyProgramStrategy {
  readonly type = LoyaltyProgramType.SPENDING_BASED;

  calculate(
    program: Pick<LoyaltyProgram, 'id' | 'type' | 'version' | 'configuration'>,
    input: LoyaltyCalculationInput,
  ): LoyaltyCalculationResult {
    const config = validateProgramConfiguration(
      program.type,
      program.configuration,
    ) as SpendingProgramConfig;
    const minMinor = toMinorUnits(config.minPurchaseAmount);

    const eligible =
      input.netEligibleMinor > 0n && input.netEligibleMinor >= minMinor;
    const spendingEarnedMinor = eligible ? input.netEligibleMinor : 0n;

    return {
      programId: program.id,
      programType: program.type,
      programVersion: program.version,
      eligible,
      reason: eligible
        ? null
        : `Purchase did not meet minimum qualifying amount (${config.minPurchaseAmount})`,
      pointsEarned: 0,
      visitsEarned: 0,
      spendingEarnedMinor,
      pointsExpiresAt: null,
      snapshot: {
        programType: program.type,
        programVersion: program.version,
        configuration: config,
        netEligibleAmount: fromMinorUnits(input.netEligibleMinor),
        eligible,
        spendingEarned: fromMinorUnits(spendingEarnedMinor),
      },
    };
  }
}

@Injectable()
export class LoyaltyEngineService {
  private readonly strategies = new Map<
    LoyaltyProgramType,
    LoyaltyProgramStrategy
  >();

  constructor() {
    this.registerStrategy(new PointsBasedStrategy());
    this.registerStrategy(new VisitsBasedStrategy());
    this.registerStrategy(new SpendingBasedStrategy());
  }

  registerStrategy(strategy: LoyaltyProgramStrategy): void {
    this.strategies.set(strategy.type, strategy);
  }

  calculateForPurchase(
    program: Pick<LoyaltyProgram, 'id' | 'type' | 'version' | 'configuration'>,
    input: LoyaltyCalculationInput,
  ): LoyaltyCalculationResult {
    const strategy = this.strategies.get(program.type);
    if (!strategy) {
      throw new Error(
        `No loyalty calculation strategy registered for program type ${program.type}`,
      );
    }
    return strategy.calculate(program, input);
  }
}
