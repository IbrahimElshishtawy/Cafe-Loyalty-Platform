import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import {
  BranchStatus,
  CafeStatus,
  LoyaltyProgramStatus,
  LoyaltyProgramType,
  LoyaltyTransactionType,
  PlatformRole,
  PurchaseStatus,
  RedemptionStatus,
  RewardType,
  TenantRole,
  TenantStatus,
} from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/database/prisma.service';

describe('Phase 5.1: Independent Audit Remediation Verification (PostgreSQL E2E)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const createdUserIds: string[] = [];
  const createdTenantIds: string[] = [];

  const uniqueSuffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const password = 'Password123!';

  let superAdminId: string;
  let superAdminToken: string;
  let ownerAId: string;
  let ownerAToken: string;
  let managerA1Id: string;
  let managerA1Token: string;
  let cashierA1Id: string;
  let customerAId: string;
  let customerBId: string;
  let ownerBId: string;
  let ownerBToken: string;

  let tenantAId: string;
  let cafeAId: string;
  let branchA1Id: string;
  let branchA2Id: string;
  let programAId: string;
  let rewardAId: string;
  let membershipAId: string;
  let loyaltyAccountAId: string;

  let tenantBId: string;
  let cafeBId: string;
  let branchB1Id: string;

  let largeTenantId: string;

  async function createUserAndLogin(opts: {
    fullName: string;
    email: string;
    platformRole?: PlatformRole;
  }): Promise<{ id: string; token: string }> {
    const hash = await bcrypt.hash(password, 10);
    const user = await prisma.user.create({
      data: {
        fullName: opts.fullName,
        email: opts.email,
        passwordHash: hash,
        platformRole: opts.platformRole ?? PlatformRole.USER,
      },
    });
    createdUserIds.push(user.id);

    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: opts.email, password })
      .expect(200);

    return { id: user.id, token: res.body.accessToken };
  }

  async function seedPurchase(opts: {
    tenantId: string;
    cafeId: string;
    branchId: string;
    membershipId: string;
    customerId: string;
    cashierId: string;
    loyaltyProgramId: string;
    amount: string;
    pointsEarned: number;
    status?: PurchaseStatus;
    createdAt: Date;
  }) {
    const purchase = await prisma.purchase.create({
      data: {
        tenantId: opts.tenantId,
        cafeId: opts.cafeId,
        branchId: opts.branchId,
        membershipId: opts.membershipId,
        customerId: opts.customerId,
        cashierId: opts.cashierId,
        loyaltyProgramId: opts.loyaltyProgramId,
        grossAmount: opts.amount,
        discountAmount: '0.00',
        netEligibleAmount: opts.amount,
        amount: opts.amount,
        currency: 'EGP',
        pointsEarned: opts.pointsEarned,
        status: opts.status ?? PurchaseStatus.COMPLETED,
        idempotencyKey: `p51-${randomUUID()}`,
        createdAt: opts.createdAt,
      },
    });
    return purchase;
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    prisma = app.get(PrismaService);

    const proPlan = await prisma.subscriptionPlan.upsert({
      where: { code: 'pro' },
      update: { maxBranches: 100, maxStaff: 200 },
      create: {
        code: 'pro',
        name: 'Pro',
        maxBranches: 100,
        maxStaff: 200,
        geofencingEnabled: true,
        campaignsEnabled: true,
      },
    });

    await prisma.subscriptionPlan.upsert({
      where: { code: 'starter' },
      update: {},
      create: {
        code: 'starter',
        name: 'Starter',
        maxBranches: 5,
        maxStaff: 20,
      },
    });

    const admin = await createUserAndLogin({
      fullName: 'P5.1 Super Admin',
      email: `p51-admin-${uniqueSuffix}@test.app`,
      platformRole: PlatformRole.SUPER_ADMIN,
    });
    superAdminId = admin.id;
    superAdminToken = admin.token;

    const ownerA = await createUserAndLogin({
      fullName: 'P5.1 Owner A',
      email: `p51-owner-a-${uniqueSuffix}@test.app`,
    });
    ownerAId = ownerA.id;
    ownerAToken = ownerA.token;

    const mgrA1 = await createUserAndLogin({
      fullName: 'P5.1 Manager A1',
      email: `p51-mgr-a1-${uniqueSuffix}@test.app`,
    });
    managerA1Id = mgrA1.id;
    managerA1Token = mgrA1.token;

    const cashierA1 = await createUserAndLogin({
      fullName: 'P5.1 Cashier A1',
      email: `p51-cashier-a1-${uniqueSuffix}@test.app`,
    });
    cashierA1Id = cashierA1.id;

    const customerA = await createUserAndLogin({
      fullName: 'P5.1 Customer A',
      email: `p51-customer-a-${uniqueSuffix}@test.app`,
    });
    customerAId = customerA.id;

    const customerB = await createUserAndLogin({
      fullName: 'P5.1 Customer B',
      email: `p51-customer-b-${uniqueSuffix}@test.app`,
    });
    customerBId = customerB.id;

    const ownerB = await createUserAndLogin({
      fullName: 'P5.1 Owner B',
      email: `p51-owner-b-${uniqueSuffix}@test.app`,
    });
    ownerBId = ownerB.id;
    ownerBToken = ownerB.token;

    // Tenant A (primary timezone, money, and activity fixture)
    const tenantA = await prisma.tenant.create({
      data: {
        name: `P51 Alpha ${uniqueSuffix}`,
        slug: `p51-alpha-${uniqueSuffix}`,
        subscriptionPlanId: proPlan.id,
      },
    });
    tenantAId = tenantA.id;
    createdTenantIds.push(tenantAId);

    const cafeA = await prisma.cafe.create({
      data: { tenantId: tenantAId, name: `P51 Cafe Alpha ${uniqueSuffix}` },
    });
    cafeAId = cafeA.id;

    const branchA1 = await prisma.branch.create({
      data: { tenantId: tenantAId, cafeId: cafeAId, name: 'P51 Branch A1' },
    });
    branchA1Id = branchA1.id;

    const branchA2 = await prisma.branch.create({
      data: { tenantId: tenantAId, cafeId: cafeAId, name: 'P51 Branch A2' },
    });
    branchA2Id = branchA2.id;

    await prisma.tenantMember.createMany({
      data: [
        { tenantId: tenantAId, userId: ownerAId, role: TenantRole.OWNER },
        { tenantId: tenantAId, userId: managerA1Id, role: TenantRole.MANAGER, branchId: branchA1Id },
        { tenantId: tenantAId, userId: cashierA1Id, role: TenantRole.CASHIER, branchId: branchA1Id },
      ],
    });

    const programA = await prisma.loyaltyProgram.create({
      data: {
        tenantId: tenantAId,
        cafeId: cafeAId,
        name: 'P51 Points Program',
        type: LoyaltyProgramType.POINTS_BASED,
        status: LoyaltyProgramStatus.ACTIVE,
        configuration: { amountPerPoint: 10, pointsPerUnit: 1, minRedeemPoints: 10 },
      },
    });
    programAId = programA.id;

    const rewardA = await prisma.reward.create({
      data: {
        tenantId: tenantAId,
        cafeId: cafeAId,
        loyaltyProgramId: programAId,
        name: 'P51 Espresso',
        rewardType: RewardType.FREE_ITEM,
        pointsRequired: 10,
      },
    });
    rewardAId = rewardA.id;

    // Customer A joins at 2026-01-14 23:00:00 UTC (= 2026-01-15 01:00:00 Africa/Cairo)
    const memA = await prisma.membership.create({
      data: {
        tenantId: tenantAId,
        cafeId: cafeAId,
        branchId: branchA1Id,
        customerId: customerAId,
        membershipNumber: `MEM-A-${uniqueSuffix}`,
        joinedAt: new Date('2026-01-14T23:00:00.000Z'),
      },
    });
    membershipAId = memA.id;

    // Customer B joins at 2026-01-14 21:00:00 UTC (= 2026-01-14 23:00:00 Africa/Cairo)
    await prisma.membership.create({
      data: {
        tenantId: tenantAId,
        cafeId: cafeAId,
        branchId: branchA1Id,
        customerId: customerBId,
        membershipNumber: `MEM-B-${uniqueSuffix}`,
        joinedAt: new Date('2026-01-14T21:00:00.000Z'),
      },
    });

    const laA = await prisma.loyaltyAccount.create({
      data: {
        tenantId: tenantAId,
        cafeId: cafeAId,
        membershipId: membershipAId,
        customerId: customerAId,
        pointsBalance: 100,
      },
    });
    loyaltyAccountAId = laA.id;

    // Tenant B (isolation target)
    const tenantB = await prisma.tenant.create({
      data: {
        name: `P51 Beta ${uniqueSuffix}`,
        slug: `p51-beta-${uniqueSuffix}`,
        subscriptionPlanId: proPlan.id,
      },
    });
    tenantBId = tenantB.id;
    createdTenantIds.push(tenantBId);

    const cafeB = await prisma.cafe.create({
      data: { tenantId: tenantBId, name: `P51 Cafe Beta ${uniqueSuffix}` },
    });
    cafeBId = cafeB.id;

    const branchB1 = await prisma.branch.create({
      data: { tenantId: tenantBId, cafeId: cafeBId, name: 'P51 Branch B1' },
    });
    branchB1Id = branchB1.id;

    await prisma.tenantMember.create({
      data: { tenantId: tenantBId, userId: ownerBId, role: TenantRole.OWNER },
    });

    // =========================================================================
    // Seed A5-001 Midnight Boundary Events (January 2026: Africa/Cairo = UTC+2)
    // =========================================================================
    // 1. 2026-01-14 21:00:00 UTC -> Cairo 2026-01-14 23:00:00 (Day: 2026-01-14)
    const pPrevDay = await seedPurchase({
      tenantId: tenantAId,
      cafeId: cafeAId,
      branchId: branchA1Id,
      membershipId: membershipAId,
      customerId: customerAId,
      cashierId: cashierA1Id,
      loyaltyProgramId: programAId,
      amount: '10.00',
      pointsEarned: 1,
      createdAt: new Date('2026-01-14T21:00:00.000Z'),
    });

    // 2. 2026-01-14 21:59:59.999 UTC -> Cairo 2026-01-14 23:59:59.999 (Day: 2026-01-14)
    await seedPurchase({
      tenantId: tenantAId,
      cafeId: cafeAId,
      branchId: branchA1Id,
      membershipId: membershipAId,
      customerId: customerAId,
      cashierId: cashierA1Id,
      loyaltyProgramId: programAId,
      amount: '20.00',
      pointsEarned: 2,
      createdAt: new Date('2026-01-14T21:59:59.999Z'),
    });

    // 3. 2026-01-14 22:00:00.000 UTC -> Cairo 2026-01-15 00:00:00.000 (Exact start of 2026-01-15)
    await seedPurchase({
      tenantId: tenantAId,
      cafeId: cafeAId,
      branchId: branchA1Id,
      membershipId: membershipAId,
      customerId: customerAId,
      cashierId: cashierA1Id,
      loyaltyProgramId: programAId,
      amount: '30.00',
      pointsEarned: 3,
      createdAt: new Date('2026-01-14T22:00:00.000Z'),
    });

    // 4. 2026-01-14 23:00:00.000 UTC -> Cairo 2026-01-15 01:00:00.000 (Day: 2026-01-15)
    const pMidnightCairo = await seedPurchase({
      tenantId: tenantAId,
      cafeId: cafeAId,
      branchId: branchA1Id,
      membershipId: membershipAId,
      customerId: customerAId,
      cashierId: cashierA1Id,
      loyaltyProgramId: programAId,
      amount: '40.00',
      pointsEarned: 4,
      createdAt: new Date('2026-01-14T23:00:00.000Z'),
    });

    // 5. 2026-01-15 22:00:00.000 UTC -> Cairo 2026-01-16 00:00:00.000 (Exclusive end boundary of 2026-01-15)
    await seedPurchase({
      tenantId: tenantAId,
      cafeId: cafeAId,
      branchId: branchA1Id,
      membershipId: membershipAId,
      customerId: customerAId,
      cashierId: cashierA1Id,
      loyaltyProgramId: programAId,
      amount: '50.00',
      pointsEarned: 5,
      createdAt: new Date('2026-01-15T22:00:00.000Z'),
    });

    // Loyalty transactions at 2026-01-14 21:00 UTC and 2026-01-14 23:00 UTC
    await prisma.loyaltyTransaction.createMany({
      data: [
        {
          tenantId: tenantAId,
          cafeId: cafeAId,
          customerId: customerAId,
          loyaltyAccountId: loyaltyAccountAId,
          purchaseId: pPrevDay.id,
          transactionType: LoyaltyTransactionType.EARN,
          points: 10,
          balanceAfter: 10,
          createdAt: new Date('2026-01-14T21:00:00.000Z'),
        },
        {
          tenantId: tenantAId,
          cafeId: cafeAId,
          customerId: customerAId,
          loyaltyAccountId: loyaltyAccountAId,
          purchaseId: pMidnightCairo.id,
          transactionType: LoyaltyTransactionType.EARN,
          points: 25,
          balanceAfter: 35,
          createdAt: new Date('2026-01-14T23:00:00.000Z'),
        },
      ],
    });

    // Reward redemption at 2026-01-14 23:00:00 UTC (= 2026-01-15 01:00 Cairo)
    await prisma.rewardRedemption.create({
      data: {
        tenantId: tenantAId,
        cafeId: cafeAId,
        branchId: branchA1Id,
        rewardId: rewardAId,
        membershipId: membershipAId,
        customerId: customerAId,
        cashierId: cashierA1Id,
        pointsSpent: 10,
        status: RedemptionStatus.COMPLETED,
        idempotencyKey: `p51-red-${randomUUID()}`,
        redeemedAt: new Date('2026-01-14T23:00:00.000Z'),
      },
    });

    // Weekly & Monthly boundary events:
    // Sunday 2026-01-18 23:00:00 UTC -> Cairo Monday 2026-01-19 01:00:00 (ISO week 2026-01-19 in Cairo vs 2026-01-12 in UTC)
    await seedPurchase({
      tenantId: tenantAId,
      cafeId: cafeAId,
      branchId: branchA1Id,
      membershipId: membershipAId,
      customerId: customerAId,
      cashierId: cashierA1Id,
      loyaltyProgramId: programAId,
      amount: '75.00',
      pointsEarned: 7,
      createdAt: new Date('2026-01-18T23:00:00.000Z'),
    });

    // 2026-01-31 23:00:00 UTC -> Cairo 2026-02-01 01:00:00 (Month 2026-02-01 in Cairo vs 2026-01-01 in UTC)
    await seedPurchase({
      tenantId: tenantAId,
      cafeId: cafeAId,
      branchId: branchA1Id,
      membershipId: membershipAId,
      customerId: customerAId,
      cashierId: cashierA1Id,
      loyaltyProgramId: programAId,
      amount: '88.00',
      pointsEarned: 8,
      createdAt: new Date('2026-01-31T23:00:00.000Z'),
    });

    // =========================================================================
    // Seed A5-002 Financial Precision Events (March 2026)
    // =========================================================================
    // 0.10 + 0.20 + 19.99 + 19.99 + 19.99 + 9999999.99 = 10000060.26
    // Refunded: 12.34 + 0.06 = 12.40
    const precisionAmounts = ['0.10', '0.20', '19.99', '19.99', '19.99', '9999999.99'];
    for (let i = 0; i < precisionAmounts.length; i++) {
      await seedPurchase({
        tenantId: tenantAId,
        cafeId: cafeAId,
        branchId: branchA1Id,
        membershipId: membershipAId,
        customerId: customerAId,
        cashierId: cashierA1Id,
        loyaltyProgramId: programAId,
        amount: precisionAmounts[i],
        pointsEarned: 1,
        createdAt: new Date(`2026-03-10T10:0${i}:00.000Z`),
      });
    }
    await seedPurchase({
      tenantId: tenantAId,
      cafeId: cafeAId,
      branchId: branchA1Id,
      membershipId: membershipAId,
      customerId: customerAId,
      cashierId: cashierA1Id,
      loyaltyProgramId: programAId,
      amount: '12.34',
      pointsEarned: 1,
      status: PurchaseStatus.REFUNDED,
      createdAt: new Date('2026-03-10T11:00:00.000Z'),
    });
    await seedPurchase({
      tenantId: tenantAId,
      cafeId: cafeAId,
      branchId: branchA1Id,
      membershipId: membershipAId,
      customerId: customerAId,
      cashierId: cashierA1Id,
      loyaltyProgramId: programAId,
      amount: '0.06',
      pointsEarned: 0,
      status: PurchaseStatus.REFUNDED,
      createdAt: new Date('2026-03-10T11:05:00.000Z'),
    });

    // =========================================================================
    // Seed A5-003 Audit Logs & Purchases on Specific Date Boundaries (April 2026)
    // =========================================================================
    await prisma.auditLog.createMany({
      data: [
        // Start of 2026-04-10 UTC
        {
          tenantId: tenantAId,
          actorId: superAdminId,
          actorRole: PlatformRole.SUPER_ADMIN,
          action: 'P51_DATE_TEST_START',
          entityType: 'Tenant',
          entityId: tenantAId,
          status: 'SUCCESS',
          createdAt: new Date('2026-04-10T00:00:00.000Z'),
        },
        // Late on 2026-04-10 UTC (23:30 UTC -> in Africa/Cairo UTC+2 this is 2026-04-11 01:30!)
        {
          tenantId: tenantAId,
          actorId: superAdminId,
          actorRole: PlatformRole.SUPER_ADMIN,
          action: 'P51_DATE_TEST_LATE',
          entityType: 'Tenant',
          entityId: tenantAId,
          status: 'SUCCESS',
          createdAt: new Date('2026-04-10T23:30:00.000Z'),
        },
        // Exact exclusive boundary for 2026-04-10 UTC: 2026-04-11 00:00:00 UTC
        {
          tenantId: tenantAId,
          actorId: superAdminId,
          actorRole: PlatformRole.SUPER_ADMIN,
          action: 'P51_DATE_TEST_NEXT_DAY',
          entityType: 'Tenant',
          entityId: tenantAId,
          status: 'SUCCESS',
          createdAt: new Date('2026-04-11T00:00:00.000Z'),
        },
      ],
    });

    // Purchases on April 10 boundaries for Manager Activity A5-003 verification
    await seedPurchase({
      tenantId: tenantAId,
      cafeId: cafeAId,
      branchId: branchA1Id,
      membershipId: membershipAId,
      customerId: customerAId,
      cashierId: cashierA1Id,
      loyaltyProgramId: programAId,
      amount: '11.00',
      pointsEarned: 1,
      createdAt: new Date('2026-04-10T00:00:00.000Z'),
    });
    await seedPurchase({
      tenantId: tenantAId,
      cafeId: cafeAId,
      branchId: branchA1Id,
      membershipId: membershipAId,
      customerId: customerAId,
      cashierId: cashierA1Id,
      loyaltyProgramId: programAId,
      amount: '22.00',
      pointsEarned: 2,
      createdAt: new Date('2026-04-10T23:30:00.000Z'),
    });
    await seedPurchase({
      tenantId: tenantAId,
      cafeId: cafeAId,
      branchId: branchA1Id,
      membershipId: membershipAId,
      customerId: customerAId,
      cashierId: cashierA1Id,
      loyaltyProgramId: programAId,
      amount: '33.00',
      pointsEarned: 3,
      createdAt: new Date('2026-04-11T00:00:00.000Z'),
    });

    // =========================================================================
    // Seed A5-004 Large Tenant Dataset (25 cafes, 25 branches)
    // =========================================================================
    const largeTenant = await prisma.tenant.create({
      data: {
        name: `P51 Large Tenant ${uniqueSuffix}`,
        slug: `p51-large-${uniqueSuffix}`,
        subscriptionPlanId: proPlan.id,
      },
    });
    largeTenantId = largeTenant.id;
    createdTenantIds.push(largeTenantId);

    const createdCafes = await Promise.all(
      Array.from({ length: 25 }, (_, i) =>
        prisma.cafe.create({
          data: {
            tenantId: largeTenantId,
            name: `Large Cafe ${String(i + 1).padStart(2, '0')}`,
          },
        }),
      ),
    );
    await prisma.branch.createMany({
      data: createdCafes.map((cafe, i) => ({
        tenantId: largeTenantId,
        cafeId: cafe.id,
        name: `Large Branch ${String(i + 1).padStart(2, '0')}`,
      })),
    });
  });

  afterAll(async () => {
    try {
      if (prisma && createdTenantIds.length > 0) {
        await prisma.auditLog.deleteMany({
          where: { tenantId: { in: createdTenantIds } },
        });
        await prisma.tenant.deleteMany({
          where: { id: { in: createdTenantIds } },
        });
      }
      if (prisma && createdUserIds.length > 0) {
        await prisma.auditLog.deleteMany({
          where: { actorId: { in: createdUserIds } },
        });
        await prisma.user.deleteMany({
          where: { id: { in: createdUserIds } },
        });
      }
    } finally {
      if (app) {
        await app.close();
      }
    }
  });

  // ==========================================================================
  // A5-001: Timezone Analytics Bucketing (PostgreSQL 16 Live Verification)
  // ==========================================================================

  describe('A5-001: Timezone Analytics Bucketing', () => {
    it('buckets midnight-adjacent UTC timestamps accurately in Africa/Cairo and respects [start, end) boundaries', async () => {
      // Query 2026-01-14 .. 2026-01-15 in Africa/Cairo (UTC+2):
      // Expected 2026-01-14 bucket: 21:00 UTC (10.00) + 21:59:59.999 UTC (20.00) = 2 purchases, 30.00
      // Expected 2026-01-15 bucket: 22:00:00 UTC (30.00) + 23:00:00 UTC (40.00) = 2 purchases, 70.00
      // Excluded: 2026-01-15 22:00:00 UTC (50.00, exact exclusive end boundary = 2026-01-16 00:00 Cairo)
      const res = await request(app.getHttpServer())
        .get('/api/v1/dashboard/analytics')
        .query({
          period: 'custom',
          from: '2026-01-14',
          to: '2026-01-15',
          timezone: 'Africa/Cairo',
        })
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(200);

      expect(res.body.purchaseTrends).toEqual([
        expect.objectContaining({
          bucket: '2026-01-14',
          completedPurchases: 2,
          revenue: '30.00',
        }),
        expect.objectContaining({
          bucket: '2026-01-15',
          completedPurchases: 2,
          revenue: '70.00',
        }),
      ]);
      expect(res.body.summary.completedPurchases).toBe(4);
      expect(res.body.summary.totalRevenue).toBe('100.00');

      // Memberships: 21:00 UTC -> 2026-01-14, 23:00 UTC -> 2026-01-15
      expect(res.body.customerGrowth).toEqual([
        { bucket: '2026-01-14', newCustomers: 1 },
        { bucket: '2026-01-15', newCustomers: 1 },
      ]);

      // Loyalty transactions: 21:00 UTC (10 pts) -> 2026-01-14, 23:00 UTC (25 pts) -> 2026-01-15
      expect(res.body.pointsTrends).toEqual([
        expect.objectContaining({ bucket: '2026-01-14', pointsEarned: 10 }),
        expect.objectContaining({ bucket: '2026-01-15', pointsEarned: 25 }),
      ]);

      // Reward redemptions: 23:00 UTC -> 2026-01-15
      expect(res.body.rewardRedemptionTrends).toEqual([
        { bucket: '2026-01-15', redemptionsCount: 1, pointsSpent: 10 },
      ]);

      // Single-day query on 2026-01-15 Africa/Cairo includes 22:00 UTC & 23:00 UTC and excludes 2026-01-15 22:00 UTC
      const singleDayCairo = await request(app.getHttpServer())
        .get('/api/v1/manager/analytics')
        .query({
          period: 'custom',
          from: '2026-01-15',
          to: '2026-01-15',
          timezone: 'Africa/Cairo',
        })
        .set('Authorization', `Bearer ${managerA1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(200);

      expect(singleDayCairo.body.purchaseTrends).toHaveLength(1);
      expect(singleDayCairo.body.purchaseTrends[0].bucket).toBe('2026-01-15');
      expect(singleDayCairo.body.purchaseTrends[0].completedPurchases).toBe(2);
      expect(singleDayCairo.body.purchaseTrends[0].revenue).toBe('70.00');
      expect(singleDayCairo.body.pointsTrends).toEqual([
        expect.objectContaining({ bucket: '2026-01-15', pointsEarned: 25 }),
      ]);
    });

    it('buckets the same events under UTC calendar days when timezone=UTC', async () => {
      // In UTC: 21:00, 21:59:59.999, 22:00, 23:00 on 2026-01-14 all belong to 2026-01-14 (10+20+30+40 = 100.00)
      // 2026-01-15 22:00 UTC belongs to 2026-01-15 (50.00)
      const res = await request(app.getHttpServer())
        .get('/api/v1/dashboard/analytics')
        .query({
          period: 'custom',
          from: '2026-01-14',
          to: '2026-01-15',
          timezone: 'UTC',
        })
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(200);

      expect(res.body.purchaseTrends).toEqual([
        expect.objectContaining({
          bucket: '2026-01-14',
          completedPurchases: 4,
          revenue: '100.00',
        }),
        expect.objectContaining({
          bucket: '2026-01-15',
          completedPurchases: 1,
          revenue: '50.00',
        }),
      ]);
    });

    it('applies identical timezone conversion semantics to weekly and monthly aggregations', async () => {
      // Weekly: Sunday 2026-01-18 23:00 UTC = Monday 2026-01-19 01:00 Africa/Cairo
      const weeklyCairo = await request(app.getHttpServer())
        .get('/api/v1/dashboard/analytics')
        .query({
          period: 'weekly',
          from: '2026-01-18',
          to: '2026-01-20',
          timezone: 'Africa/Cairo',
        })
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(200);

      expect(weeklyCairo.body.range.granularity).toBe('week');
      expect(weeklyCairo.body.purchaseTrends).toEqual([
        expect.objectContaining({
          bucket: '2026-01-19',
          completedPurchases: 1,
          revenue: '75.00',
        }),
      ]);

      const weeklyUtc = await request(app.getHttpServer())
        .get('/api/v1/dashboard/analytics')
        .query({
          period: 'weekly',
          from: '2026-01-18',
          to: '2026-01-20',
          timezone: 'UTC',
        })
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(200);

      expect(weeklyUtc.body.purchaseTrends).toEqual([
        expect.objectContaining({
          bucket: '2026-01-12',
          completedPurchases: 1,
          revenue: '75.00',
        }),
      ]);

      // Monthly: 2026-01-31 23:00 UTC = 2026-02-01 01:00 Africa/Cairo
      const monthlyCairo = await request(app.getHttpServer())
        .get('/api/v1/dashboard/analytics')
        .query({
          period: 'monthly',
          from: '2026-01-31',
          to: '2026-02-02',
          timezone: 'Africa/Cairo',
        })
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(200);

      expect(monthlyCairo.body.range.granularity).toBe('month');
      expect(monthlyCairo.body.purchaseTrends).toEqual([
        expect.objectContaining({
          bucket: '2026-02-01',
          completedPurchases: 1,
          revenue: '88.00',
        }),
      ]);

      const monthlyUtc = await request(app.getHttpServer())
        .get('/api/v1/dashboard/analytics')
        .query({
          period: 'monthly',
          from: '2026-01-31',
          to: '2026-02-02',
          timezone: 'UTC',
        })
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(200);

      expect(monthlyUtc.body.purchaseTrends).toEqual([
        expect.objectContaining({
          bucket: '2026-01-01',
          completedPurchases: 1,
          revenue: '88.00',
        }),
      ]);
    });
  });

  // ==========================================================================
  // A5-002: Exact Financial Analytics
  // ==========================================================================

  describe('A5-002: Exact Financial Analytics', () => {
    it('computes exact minor-unit totals without floating-point drift, handles large values, refunds, and zero revenue', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/dashboard/analytics')
        .query({
          period: 'custom',
          from: '2026-03-10',
          to: '2026-03-10',
          timezone: 'UTC',
        })
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(200);

      expect(res.body.summary.completedPurchases).toBe(6);
      expect(res.body.summary.totalRevenue).toBe('10000060.26');
      expect(res.body.summary.refundedPurchases).toBe(2);
      expect(res.body.summary.totalRefundedAmount).toBe('12.40');

      // Zero revenue day
      const zeroRes = await request(app.getHttpServer())
        .get('/api/v1/dashboard/analytics')
        .query({
          period: 'custom',
          from: '2026-03-15',
          to: '2026-03-15',
          timezone: 'UTC',
        })
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(200);

      expect(zeroRes.body.summary.completedPurchases).toBe(0);
      expect(zeroRes.body.summary.totalRevenue).toBe('0.00');
      expect(zeroRes.body.summary.totalRefundedAmount).toBe('0.00');
    });
  });

  // ==========================================================================
  // A5-003: Date-Only Filters & Range Validation
  // ==========================================================================

  describe('A5-003: Date-Only Filters & Range Validation across Audit, Owner Activity, and Manager Activity', () => {
    it('includes full final day for date-only `to` and excludes next-day midnight in UTC and Africa/Cairo', async () => {
      // 1. Platform Admin Audit Logs (UTC): 00:00 & 23:30 included; 2026-04-11 00:00 excluded
      const auditUtc = await request(app.getHttpServer())
        .get('/api/v1/platform-admin/audit-logs')
        .query({
          tenantId: tenantAId,
          from: '2026-04-10',
          to: '2026-04-10',
          timezone: 'UTC',
        })
        .set('Authorization', `Bearer ${superAdminToken}`)
        .expect(200);

      const utcActions = auditUtc.body.data.map((l: any) => l.action);
      expect(utcActions).toContain('P51_DATE_TEST_START');
      expect(utcActions).toContain('P51_DATE_TEST_LATE');
      expect(utcActions).not.toContain('P51_DATE_TEST_NEXT_DAY');

      // Africa/Cairo (UTC+2 in April before DST): 2026-04-10 23:30 UTC is 2026-04-11 01:30 Cairo -> excluded from 2026-04-10 Cairo!
      const auditCairo = await request(app.getHttpServer())
        .get('/api/v1/platform-admin/audit-logs')
        .query({
          tenantId: tenantAId,
          from: '2026-04-10',
          to: '2026-04-10',
          timezone: 'Africa/Cairo',
        })
        .set('Authorization', `Bearer ${superAdminToken}`)
        .expect(200);

      const cairoActions = auditCairo.body.data.map((l: any) => l.action);
      expect(cairoActions).toContain('P51_DATE_TEST_START');
      expect(cairoActions).not.toContain('P51_DATE_TEST_LATE');
      expect(cairoActions).not.toContain('P51_DATE_TEST_NEXT_DAY');

      // 2. Owner Activity (UTC)
      const ownerAct = await request(app.getHttpServer())
        .get('/api/v1/dashboard/activity')
        .query({ from: '2026-04-10', to: '2026-04-10', timezone: 'UTC' })
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(200);
      const ownerActions = ownerAct.body.data.map((l: any) => l.action);
      expect(ownerActions).toContain('P51_DATE_TEST_START');
      expect(ownerActions).toContain('P51_DATE_TEST_LATE');
      expect(ownerActions).not.toContain('P51_DATE_TEST_NEXT_DAY');

      // 3. Manager Activity (UTC vs Africa/Cairo)
      const mgrActUtc = await request(app.getHttpServer())
        .get('/api/v1/manager/activity')
        .query({ from: '2026-04-10', to: '2026-04-10', timezone: 'UTC' })
        .set('Authorization', `Bearer ${managerA1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(200);
      expect(mgrActUtc.body.data.map((p: any) => p.amount).sort()).toEqual([
        '11.00',
        '22.00',
      ]);

      const mgrActCairo = await request(app.getHttpServer())
        .get('/api/v1/manager/activity')
        .query({ from: '2026-04-10', to: '2026-04-10', timezone: 'Africa/Cairo' })
        .set('Authorization', `Bearer ${managerA1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(200);
      expect(mgrActCairo.body.data.map((p: any) => p.amount)).toEqual(['11.00']);
    });

    it('rejects malformed dates, reversed from > to, invalid timezone, and excessive range across all 3 endpoints', async () => {
      const endpoints = [
        {
          url: '/api/v1/platform-admin/audit-logs',
          token: superAdminToken,
          tenantHeader: undefined,
        },
        {
          url: '/api/v1/dashboard/activity',
          token: ownerAToken,
          tenantHeader: tenantAId,
        },
        {
          url: '/api/v1/manager/activity',
          token: managerA1Token,
          tenantHeader: tenantAId,
        },
      ];

      for (const ep of endpoints) {
        const makeReq = (query: Record<string, string>) => {
          const req = request(app.getHttpServer())
            .get(ep.url)
            .query(query)
            .set('Authorization', `Bearer ${ep.token}`);
          if (ep.tenantHeader) req.set('X-Tenant-Id', ep.tenantHeader);
          return req;
        };

        await makeReq({ from: 'not-a-date' }).expect(400);
        await makeReq({ from: '2026-04-15', to: '2026-04-10' }).expect(400);
        await makeReq({
          from: '2026-04-10',
          to: '2026-04-10',
          timezone: 'Invalid/Zone',
        }).expect(400);
        await makeReq({ from: '2024-01-01', to: '2026-04-10' }).expect(400);
      }
    });
  });

  // ==========================================================================
  // A5-004: Bounded Tenant Details Queries
  // ==========================================================================

  describe('A5-004: Bounded Tenant Details Pagination', () => {
    it('returns bounded default pages with exact totals, supports custom pagination, enforces max limit, and prevents leakage', async () => {
      // Default pagination: 20 cafes, 20 branches out of 25
      const defaultRes = await request(app.getHttpServer())
        .get(`/api/v1/platform-admin/tenants/${largeTenantId}`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .expect(200);

      expect(defaultRes.body.cafes).toHaveLength(20);
      expect(defaultRes.body.branches).toHaveLength(20);
      expect(defaultRes.body.cafesMeta).toEqual({
        total: 25,
        page: 1,
        limit: 20,
        totalPages: 2,
      });
      expect(defaultRes.body.branchesMeta).toEqual({
        total: 25,
        page: 1,
        limit: 20,
        totalPages: 2,
      });
      expect(defaultRes.body.statistics.totalCafes).toBe(25);
      expect(defaultRes.body.statistics.totalBranches).toBe(25);

      // Zero leakage from Tenant A or Tenant B
      const returnedCafeIds = new Set(defaultRes.body.cafes.map((c: any) => c.id));
      expect(returnedCafeIds.has(cafeAId)).toBe(false);
      expect(returnedCafeIds.has(cafeBId)).toBe(false);

      // Page 2 with limit 10 for cafes; page 3 with limit 10 for branches (5 remaining)
      const pagedRes = await request(app.getHttpServer())
        .get(`/api/v1/platform-admin/tenants/${largeTenantId}`)
        .query({
          cafesPage: 2,
          cafesLimit: 10,
          branchesPage: 3,
          branchesLimit: 10,
        })
        .set('Authorization', `Bearer ${superAdminToken}`)
        .expect(200);

      expect(pagedRes.body.cafes).toHaveLength(10);
      expect(pagedRes.body.branches).toHaveLength(5);
      expect(pagedRes.body.cafesMeta.page).toBe(2);
      expect(pagedRes.body.branchesMeta.page).toBe(3);

      // Max page size (50) succeeds and returns all 25
      const maxRes = await request(app.getHttpServer())
        .get(`/api/v1/platform-admin/tenants/${largeTenantId}`)
        .query({ cafesLimit: 50, branchesLimit: 50 })
        .set('Authorization', `Bearer ${superAdminToken}`)
        .expect(200);
      expect(maxRes.body.cafes).toHaveLength(25);
      expect(maxRes.body.branches).toHaveLength(25);

      // Invalid pagination rejected with 400
      await request(app.getHttpServer())
        .get(`/api/v1/platform-admin/tenants/${largeTenantId}`)
        .query({ cafesLimit: 51 })
        .set('Authorization', `Bearer ${superAdminToken}`)
        .expect(400);

      await request(app.getHttpServer())
        .get(`/api/v1/platform-admin/tenants/${largeTenantId}`)
        .query({ branchesPage: 0 })
        .set('Authorization', `Bearer ${superAdminToken}`)
        .expect(400);
    });
  });

  // ==========================================================================
  // A5-005 & A5-006: Admin CRUD Coverage, Failure Audit Logging, & Security
  // ==========================================================================

  describe('A5-005 & A5-006: Admin CRUD Endpoints, Failure Audit Logs, and Security Boundaries', () => {
    it('covers POST/PATCH tenants, PATCH cafe, GET tenant activity, and logs SUCCESS + FAILURE audit records', async () => {
      const slug = `p51-crud-${uniqueSuffix}`;

      // 1. POST /platform-admin/tenants -> 201 + SUCCESS audit
      const createRes = await request(app.getHttpServer())
        .post('/api/v1/platform-admin/tenants')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          name: 'P51 CRUD Tenant',
          slug,
          planCode: 'starter',
          ownerIdentifier: `p51-owner-a-${uniqueSuffix}@test.app`,
        })
        .expect(201);

      const newTenantId = createRes.body.id;
      createdTenantIds.push(newTenantId);
      expect(createRes.body.slug).toBe(slug);

      // 2. Duplicate slug -> 409 + FAILURE audit (and no duplicate tenant created)
      await request(app.getHttpServer())
        .post('/api/v1/platform-admin/tenants')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ name: 'Duplicate Tenant', slug })
        .expect(409);

      const failCreateLogs = await request(app.getHttpServer())
        .get('/api/v1/platform-admin/audit-logs')
        .query({
          actorId: superAdminId,
          action: 'PLATFORM_TENANT_CREATED',
          status: 'FAILURE',
        })
        .set('Authorization', `Bearer ${superAdminToken}`)
        .expect(200);
      expect(
        failCreateLogs.body.data.some(
          (l: any) => l.metadata?.slug === slug && l.status === 'FAILURE',
        ),
      ).toBe(true);

      // 3. PATCH /platform-admin/tenants/:tenantId -> 200
      const updateTenantRes = await request(app.getHttpServer())
        .patch(`/api/v1/platform-admin/tenants/${newTenantId}`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ name: 'P51 CRUD Tenant Updated', planCode: 'pro' })
        .expect(200);
      expect(updateTenantRes.body.name).toBe('P51 CRUD Tenant Updated');
      expect(updateTenantRes.body.subscriptionPlan.code).toBe('pro');

      // 4. GET /platform-admin/tenants/:tenantId/activity -> lists both CREATED and UPDATED
      const tenantActivityRes = await request(app.getHttpServer())
        .get(`/api/v1/platform-admin/tenants/${newTenantId}/activity`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .expect(200);
      const actActions = tenantActivityRes.body.data.map((l: any) => l.action);
      expect(actActions).toContain('PLATFORM_TENANT_CREATED');
      expect(actActions).toContain('PLATFORM_TENANT_UPDATED');

      // 5. PATCH /platform-admin/cafes/:cafeId -> 200
      const updateCafeRes = await request(app.getHttpServer())
        .patch(`/api/v1/platform-admin/cafes/${cafeBId}`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          name: `P51 Cafe Beta Updated ${uniqueSuffix}`,
          description: 'Updated via platform admin',
        })
        .expect(200);
      expect(updateCafeRes.body.description).toBe('Updated via platform admin');

      // 6. Missing resource IDs -> 404 + FAILURE audit records (and no credentials in metadata)
      const missingId = randomUUID();
      await request(app.getHttpServer())
        .patch(`/api/v1/platform-admin/tenants/${missingId}/status`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ status: TenantStatus.SUSPENDED })
        .expect(404);

      await request(app.getHttpServer())
        .patch(`/api/v1/platform-admin/cafes/${missingId}/status`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ status: CafeStatus.SUSPENDED })
        .expect(404);

      await request(app.getHttpServer())
        .patch(`/api/v1/platform-admin/branches/${missingId}/status`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ status: BranchStatus.INACTIVE })
        .expect(404);

      const failureLogsRes = await request(app.getHttpServer())
        .get('/api/v1/platform-admin/audit-logs')
        .query({ actorId: superAdminId, status: 'FAILURE', limit: 20 })
        .set('Authorization', `Bearer ${superAdminToken}`)
        .expect(200);

      const failureEntityIds = failureLogsRes.body.data.map((l: any) => l.entityId);
      expect(failureEntityIds).toContain(missingId);
      // Ensure no password/token fields leaked into any failure audit metadata
      for (const log of failureLogsRes.body.data) {
        const serialized = JSON.stringify(log.metadata ?? {});
        expect(serialized).not.toContain(password);
        expect(serialized).not.toContain(superAdminToken);
      }

      // 7. Invalid UUIDs -> 400; Unauthorized -> 401; Cross-tenant/Cross-branch -> 403/404
      await request(app.getHttpServer())
        .get('/api/v1/platform-admin/tenants/not-a-uuid')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .expect(400);

      await request(app.getHttpServer())
        .get('/api/v1/platform-admin/tenants')
        .expect(401);

      await request(app.getHttpServer())
        .post('/api/v1/platform-admin/tenants')
        .set('Authorization', `Bearer ${ownerBToken}`)
        .send({ name: 'Unauthorized', slug: `unauth-${uniqueSuffix}` })
        .expect(403);

      await request(app.getHttpServer())
        .get('/api/v1/manager/activity')
        .query({ branchId: branchA2Id })
        .set('Authorization', `Bearer ${managerA1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(403);

      await request(app.getHttpServer())
        .get('/api/v1/dashboard/analytics')
        .query({ branchId: branchB1Id })
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(404);
    });
  });
});
