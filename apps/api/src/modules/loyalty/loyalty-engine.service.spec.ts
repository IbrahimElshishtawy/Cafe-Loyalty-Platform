import { LoyaltyProgramType } from '@prisma/client';
import { toMinorUnits } from '../../common/utilities/money.util';
import { LoyaltyEngineService } from './loyalty-engine.service';
import { validateProgramConfiguration } from './loyalty-program.config';

describe('LoyaltyEngineService & Configuration Validation', () => {
  const engine = new LoyaltyEngineService();

  it('calculates POINTS_BASED earnings with minimum purchase, rounding, and expiry', () => {
    const program = {
      id: 'prog-pts',
      type: LoyaltyProgramType.POINTS_BASED,
      version: 2,
      configuration: {
        amountPerPoint: '10.00',
        pointsPerUnit: 1,
        minPurchaseAmount: '25.00',
        roundingPolicy: 'FLOOR',
        pointsExpiryDays: 90,
        currency: 'EGP',
      },
    };

    const belowMin = engine.calculateForPurchase(program, {
      netEligibleMinor: toMinorUnits('20.00'),
    });
    expect(belowMin.eligible).toBe(false);
    expect(belowMin.pointsEarned).toBe(0);

    const eligible = engine.calculateForPurchase(program, {
      netEligibleMinor: toMinorUnits('155.00'),
      now: new Date('2026-01-01T00:00:00.000Z'),
    });
    expect(eligible.eligible).toBe(true);
    expect(eligible.pointsEarned).toBe(15);
    expect(eligible.programVersion).toBe(2);
    expect(eligible.pointsExpiresAt).toEqual(
      new Date('2026-04-01T00:00:00.000Z'),
    );
  });

  it('calculates VISITS_BASED earnings only for qualifying purchases', () => {
    const program = {
      id: 'prog-visits',
      type: LoyaltyProgramType.VISITS_BASED,
      version: 1,
      configuration: {
        requiredQualifyingPurchases: 5,
        minPurchaseAmount: '30.00',
        onePurchaseCountsAsOneVisit: true,
        allowQrVisitWithoutPurchase: false,
      },
    };

    const tooSmall = engine.calculateForPurchase(program, {
      netEligibleMinor: toMinorUnits('29.99'),
    });
    expect(tooSmall.eligible).toBe(false);
    expect(tooSmall.visitsEarned).toBe(0);

    const ok = engine.calculateForPurchase(program, {
      netEligibleMinor: toMinorUnits('30.00'),
    });
    expect(ok.eligible).toBe(true);
    expect(ok.visitsEarned).toBe(1);
    expect(ok.pointsEarned).toBe(0);
  });

  it('calculates SPENDING_BASED earnings accurately', () => {
    const program = {
      id: 'prog-spend',
      type: LoyaltyProgramType.SPENDING_BASED,
      version: 1,
      configuration: {
        spendingThreshold: '1000.00',
        minPurchaseAmount: '50.00',
      },
    };

    const below = engine.calculateForPurchase(program, {
      netEligibleMinor: toMinorUnits('40.00'),
    });
    expect(below.eligible).toBe(false);
    expect(below.spendingEarnedMinor).toBe(0n);

    const ok = engine.calculateForPurchase(program, {
      netEligibleMinor: toMinorUnits('250.50'),
    });
    expect(ok.eligible).toBe(true);
    expect(ok.spendingEarnedMinor).toBe(25050n);
  });

  it('rejects invalid program configurations', () => {
    expect(() =>
      validateProgramConfiguration(LoyaltyProgramType.POINTS_BASED, {
        amountPerPoint: '-5',
      }),
    ).toThrow();
    expect(() =>
      validateProgramConfiguration(LoyaltyProgramType.VISITS_BASED, {
        requiredQualifyingPurchases: 0,
      }),
    ).toThrow();
    expect(() =>
      validateProgramConfiguration(LoyaltyProgramType.SPENDING_BASED, {
        spendingThreshold: '0',
      }),
    ).toThrow();
  });
});
