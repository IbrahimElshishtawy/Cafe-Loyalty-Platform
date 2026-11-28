import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import {
  LoyaltyProgramType,
  LoyaltyTransactionType,
  PurchaseStatus,
} from '@prisma/client';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/database/prisma.service';

describe('Phase 3 — Purchases & Independent Loyalty Engine E2E', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const ts = Date.now();
  const ownerAEmail = `p3-owner-a-${ts}@test.app`;
  const ownerBEmail = `p3-owner-b-${ts}@test.app`;
  const ownerCEmail = `p3-owner-c-${ts}@test.app`;
  const cashierA1Email = `p3-cashier-a1-${ts}@test.app`;
  const customer1Email = `p3-cust-1-${ts}@test.app`;
  const customer2Email = `p3-cust-2-${ts}@test.app`;

  let ownerAToken: string;
  let ownerBToken: string;
  let ownerCToken: string;
  let cashierA1Token: string;
  let customer1Token: string;
  let customer2Token: string;

  let customer1Id: string;
  let customer2Id: string;
  let customer1Qr: string;

  let tenantAId: string;
  let tenantBId: string;
  let tenantCId: string;

  let cafeAId: string; // POINTS_BASED
  let cafeBId: string; // VISITS_BASED
  let cafeCId: string; // SPENDING_BASED

  let branchA1Id: string;
  let branchA2Id: string;
  let branchB1Id: string;
  let branchC1Id: string;

  let programAId: string;
  let rewardAPointsId: string;
  let rewardAExpiredId: string;
  let rewardBVisitsId: string;
  let rewardCSpendingId: string;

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

    // Register actors
    const reg = async (fullName: string, email: string) => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send({ fullName, email, password: 'Password123!' })
        .expect(201);
      return res.body;
    };

    ownerAToken = (await reg('P3 Owner A', ownerAEmail)).accessToken;
    ownerBToken = (await reg('P3 Owner B', ownerBEmail)).accessToken;
    ownerCToken = (await reg('P3 Owner C', ownerCEmail)).accessToken;
    cashierA1Token = (await reg('P3 Cashier A1', cashierA1Email)).accessToken;

    const c1 = await reg('P3 Customer 1', customer1Email);
    customer1Token = c1.accessToken;
    customer1Id = c1.user.id;

    const c2 = await reg('P3 Customer 2', customer2Email);
    customer2Token = c2.accessToken;
    customer2Id = c2.user.id;

    // Customer 1 static QR
    const qrRes = await request(app.getHttpServer())
      .get('/api/v1/qr/me')
      .set('Authorization', `Bearer ${customer1Token}`)
      .expect(200);
    customer1Qr = qrRes.body.qrCode;

    // Create 3 independent tenants, cafes, and branches
    tenantAId = (
      await request(app.getHttpServer())
        .post('/api/v1/tenants')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .send({ name: 'Points Roasters A', slug: `p3-ta-${ts}`, planCode: 'growth' })
        .expect(201)
    ).body.id;

    tenantBId = (
      await request(app.getHttpServer())
        .post('/api/v1/tenants')
        .set('Authorization', `Bearer ${ownerBToken}`)
        .send({ name: 'Visits Cafe B', slug: `p3-tb-${ts}`, planCode: 'starter' })
        .expect(201)
    ).body.id;

    tenantCId = (
      await request(app.getHttpServer())
        .post('/api/v1/tenants')
        .set('Authorization', `Bearer ${ownerCToken}`)
        .send({ name: 'Spending Lounge C', slug: `p3-tc-${ts}`, planCode: 'starter' })
        .expect(201)
    ).body.id;

    cafeAId = (
      await request(app.getHttpServer())
        .post('/api/v1/cafes')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('X-Tenant-Id', tenantAId)
        .send({ name: 'Cafe A (Points)' })
        .expect(201)
    ).body.id;

    branchA1Id = (
      await request(app.getHttpServer())
        .post(`/api/v1/cafes/${cafeAId}/branches`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('X-Tenant-Id', tenantAId)
        .send({ name: 'A Branch 1' })
        .expect(201)
    ).body.id;

    branchA2Id = (
      await request(app.getHttpServer())
        .post(`/api/v1/cafes/${cafeAId}/branches`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('X-Tenant-Id', tenantAId)
        .send({ name: 'A Branch 2' })
        .expect(201)
    ).body.id;

    await request(app.getHttpServer())
      .post(`/api/v1/tenants/${tenantAId}/members`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('X-Tenant-Id', tenantAId)
      .send({ identifier: cashierA1Email, role: 'CASHIER', branchId: branchA1Id })
      .expect(201);

    cafeBId = (
      await request(app.getHttpServer())
        .post('/api/v1/cafes')
        .set('Authorization', `Bearer ${ownerBToken}`)
        .set('X-Tenant-Id', tenantBId)
        .send({ name: 'Cafe B (Visits)' })
        .expect(201)
    ).body.id;

    branchB1Id = (
      await request(app.getHttpServer())
        .post(`/api/v1/cafes/${cafeBId}/branches`)
        .set('Authorization', `Bearer ${ownerBToken}`)
        .set('X-Tenant-Id', tenantBId)
        .send({ name: 'B Branch 1' })
        .expect(201)
    ).body.id;

    cafeCId = (
      await request(app.getHttpServer())
        .post('/api/v1/cafes')
        .set('Authorization', `Bearer ${ownerCToken}`)
        .set('X-Tenant-Id', tenantCId)
        .send({ name: 'Cafe C (Spending)' })
        .expect(201)
    ).body.id;

    branchC1Id = (
      await request(app.getHttpServer())
        .post(`/api/v1/cafes/${cafeCId}/branches`)
        .set('Authorization', `Bearer ${ownerCToken}`)
        .set('X-Tenant-Id', tenantCId)
        .send({ name: 'C Branch 1' })
        .expect(201)
    ).body.id;

    // Customer 1 joins all 3 cafes
    for (const cafeId of [cafeAId, cafeBId, cafeCId]) {
      await request(app.getHttpServer())
        .post('/api/v1/memberships/join')
        .set('Authorization', `Bearer ${customer1Token}`)
        .send({ cafeId })
        .expect(201);
    }
  });

  afterAll(async () => {
    for (const tid of [tenantAId, tenantBId, tenantCId]) {
      if (tid) await prisma.tenant.deleteMany({ where: { id: tid } });
    }
    await prisma.user.deleteMany({
      where: {
        email: {
          in: [
            ownerAEmail,
            ownerBEmail,
            ownerCEmail,
            cashierA1Email,
            customer1Email,
            customer2Email,
          ],
        },
      },
    });
    await app.close();
  });

  describe('1. Independent Loyalty Programs & Isolation', () => {
    it('configures 3 different program types independently and enforces isolation & RBAC', async () => {
      // Cashier cannot create a loyalty program -> 403
      await request(app.getHttpServer())
        .post('/api/v1/loyalty/programs')
        .set('Authorization', `Bearer ${cashierA1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .send({
          cafeId: cafeAId,
          name: 'Unauthorized',
          type: LoyaltyProgramType.POINTS_BASED,
          configuration: { amountPerPoint: '10.00' },
        })
        .expect(403);

      // Cafe A -> POINTS_BASED (10 EGP = 1 point, min 20 EGP, FLOOR)
      const progA = await request(app.getHttpServer())
        .post('/api/v1/loyalty/programs')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('X-Tenant-Id', tenantAId)
        .send({
          cafeId: cafeAId,
          name: 'Cafe A Points',
          type: LoyaltyProgramType.POINTS_BASED,
          configuration: {
            amountPerPoint: '10.00',
            pointsPerUnit: 1,
            minPurchaseAmount: '20.00',
            roundingPolicy: 'FLOOR',
            currency: 'EGP',
          },
        })
        .expect(201);
      programAId = progA.body.id;

      // Second ACTIVE program for Cafe A must be rejected by DB partial unique index -> 409
      await request(app.getHttpServer())
        .post('/api/v1/loyalty/programs')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('X-Tenant-Id', tenantAId)
        .send({
          cafeId: cafeAId,
          name: 'Duplicate Active Program',
          type: LoyaltyProgramType.VISITS_BASED,
          configuration: { requiredQualifyingPurchases: 5 },
        })
        .expect(409);

      // Cafe B -> VISITS_BASED (3 qualifying purchases >= 30 EGP)
      await request(app.getHttpServer())
        .post('/api/v1/loyalty/programs')
        .set('Authorization', `Bearer ${ownerBToken}`)
        .set('X-Tenant-Id', tenantBId)
        .send({
          cafeId: cafeBId,
          name: 'Cafe B Visits',
          type: LoyaltyProgramType.VISITS_BASED,
          configuration: {
            requiredQualifyingPurchases: 3,
            minPurchaseAmount: '30.00',
            onePurchaseCountsAsOneVisit: true,
            allowQrVisitWithoutPurchase: false,
          },
        })
        .expect(201);

      // Cafe C -> SPENDING_BASED (1000 EGP threshold, min 50 EGP)
      await request(app.getHttpServer())
        .post('/api/v1/loyalty/programs')
        .set('Authorization', `Bearer ${ownerCToken}`)
        .set('X-Tenant-Id', tenantCId)
        .send({
          cafeId: cafeCId,
          name: 'Cafe C Spending',
          type: LoyaltyProgramType.SPENDING_BASED,
          configuration: {
            spendingThreshold: '1000.00',
            minPurchaseAmount: '50.00',
          },
        })
        .expect(201);

      // Cross-tenant isolation: Owner B cannot read or modify Cafe A's program
      await request(app.getHttpServer())
        .get(`/api/v1/loyalty/programs/cafe/${cafeAId}`)
        .set('Authorization', `Bearer ${ownerBToken}`)
        .set('X-Tenant-Id', tenantBId)
        .expect(404);

      await request(app.getHttpServer())
        .patch(`/api/v1/loyalty/programs/${programAId}`)
        .set('Authorization', `Bearer ${ownerBToken}`)
        .set('X-Tenant-Id', tenantBId)
        .send({ name: 'Hacked' })
        .expect(404);

      // Changing program type without confirmTypeChange=true is rejected -> 400
      await request(app.getHttpServer())
        .patch(`/api/v1/loyalty/programs/${programAId}`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('X-Tenant-Id', tenantAId)
        .send({
          type: LoyaltyProgramType.VISITS_BASED,
          configuration: { requiredQualifyingPurchases: 5 },
        })
        .expect(400);
    });
  });

  describe('2. Points-Based Purchases, Idempotency, Ledger & Refunds', () => {
    it('records points purchases, enforces idempotency, rejects invalid/wrong-branch/non-member, and handles refunds', async () => {
      // Invalid amount -> 400
      await request(app.getHttpServer())
        .post('/api/v1/purchases')
        .set('Authorization', `Bearer ${cashierA1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .send({
          branchId: branchA1Id,
          customerQrCode: customer1Qr,
          grossAmount: '100.00',
          discountAmount: '120.00',
          idempotencyKey: `p3-bad-amt-${ts}`,
        })
        .expect(400);

      // Wrong branch for branch-locked Cashier A1 -> 403
      await request(app.getHttpServer())
        .post('/api/v1/purchases')
        .set('Authorization', `Bearer ${cashierA1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .send({
          branchId: branchA2Id,
          customerQrCode: customer1Qr,
          grossAmount: '100.00',
          idempotencyKey: `p3-wrong-br-${ts}`,
        })
        .expect(403);

      // Non-member customer 2 -> 403
      await request(app.getHttpServer())
        .post('/api/v1/purchases')
        .set('Authorization', `Bearer ${cashierA1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .send({
          branchId: branchA1Id,
          customerId: customer2Id,
          grossAmount: '100.00',
          idempotencyKey: `p3-non-member-${ts}`,
        })
        .expect(403);

      // Valid purchase: 155.00 gross - 5.00 discount = 150.00 net -> 15 points
      const idempKey = `p3-pts-1-${ts}`;
      const p1 = await request(app.getHttpServer())
        .post('/api/v1/purchases')
        .set('Authorization', `Bearer ${cashierA1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .send({
          branchId: branchA1Id,
          customerQrCode: customer1Qr,
          grossAmount: '155.00',
          discountAmount: '5.00',
          idempotencyKey: idempKey,
        })
        .expect(201);

      expect(p1.body.purchase.pointsEarned).toBe(15);
      expect(p1.body.loyaltyOutcome.updatedPointsBalance).toBe(15);

      // Idempotent replay -> returns same purchase, does NOT double points!
      const p1Replay = await request(app.getHttpServer())
        .post('/api/v1/purchases')
        .set('Authorization', `Bearer ${cashierA1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .send({
          branchId: branchA1Id,
          customerQrCode: customer1Qr,
          grossAmount: '155.00',
          discountAmount: '5.00',
          idempotencyKey: idempKey,
        })
        .expect(201);

      expect(p1Replay.body.idempotentReplay).toBe(true);
      expect(p1Replay.body.purchase.id).toBe(p1.body.purchase.id);

      // Below minimum purchase (15.00 < 20.00) -> 0 points
      const pSmall = await request(app.getHttpServer())
        .post('/api/v1/purchases')
        .set('Authorization', `Bearer ${cashierA1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .send({
          branchId: branchA1Id,
          customerQrCode: customer1Qr,
          grossAmount: '15.00',
          idempotencyKey: `p3-pts-small-${ts}`,
        })
        .expect(201);
      expect(pSmall.body.purchase.pointsEarned).toBe(0);

      // Cashier CANNOT refund -> 403
      await request(app.getHttpServer())
        .post(`/api/v1/purchases/${p1.body.purchase.id}/refund`)
        .set('Authorization', `Bearer ${cashierA1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .send({ reason: 'Unauthorized attempt' })
        .expect(403);

      // Owner refunds p1 -> appends REFUND (-15), balance returns to 0
      const refunded = await request(app.getHttpServer())
        .post(`/api/v1/purchases/${p1.body.purchase.id}/refund`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('X-Tenant-Id', tenantAId)
        .send({ reason: 'Customer returned order' })
        .expect(200);
      expect(refunded.body.status).toBe(PurchaseStatus.REFUNDED);

      // Duplicate refund must fail -> 409
      await request(app.getHttpServer())
        .post(`/api/v1/purchases/${p1.body.purchase.id}/refund`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('X-Tenant-Id', tenantAId)
        .send({ reason: 'Duplicate' })
        .expect(409);

      // Verify append-only ledger has both EARN (+15) and REFUND (-15) and balance is 0
      const statusA = await request(app.getHttpServer())
        .get(`/api/v1/loyalty/status/cafe/${cafeAId}`)
        .set('Authorization', `Bearer ${customer1Token}`)
        .expect(200);
      expect(statusA.body.pointsWallet.currentBalance).toBe(0);

      const historyA = await request(app.getHttpServer())
        .get(`/api/v1/loyalty/transactions/cafe/${cafeAId}`)
        .set('Authorization', `Bearer ${customer1Token}`)
        .expect(200);
      const types = historyA.body.pointsLedger.data.map(
        (t: any) => t.transactionType,
      );
      expect(types).toContain(LoyaltyTransactionType.EARN);
      expect(types).toContain(LoyaltyTransactionType.REFUND);
    });
  });

  describe('3. Rewards, Cross-Cafe Isolation & Concurrent Redemptions', () => {
    it('enforces expired reward, cross-cafe rejection, insufficient points, idempotency, and concurrent race protection', async () => {
      // Create rewards in Cafe A (80 pts) and an expired reward
      rewardAPointsId = (
        await request(app.getHttpServer())
          .post('/api/v1/rewards')
          .set('Authorization', `Bearer ${ownerAToken}`)
          .set('X-Tenant-Id', tenantAId)
          .send({
            cafeId: cafeAId,
            loyaltyProgramId: programAId,
            name: 'Free Latte',
            pointsRequired: 80,
          })
          .expect(201)
      ).body.id;

      rewardAExpiredId = (
        await request(app.getHttpServer())
          .post('/api/v1/rewards')
          .set('Authorization', `Bearer ${ownerAToken}`)
          .set('X-Tenant-Id', tenantAId)
          .send({
            cafeId: cafeAId,
            name: 'Expired Promo',
            pointsRequired: 10,
            validUntil: new Date(Date.now() - 86_400_000).toISOString(),
          })
          .expect(201)
      ).body.id;

      // Earn 100 points at Cafe A (1000.00 EGP purchase)
      const bigPurchase = await request(app.getHttpServer())
        .post('/api/v1/purchases')
        .set('Authorization', `Bearer ${cashierA1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .send({
          branchId: branchA1Id,
          customerQrCode: customer1Qr,
          grossAmount: '1000.00',
          idempotencyKey: `p3-pts-1000-${ts}`,
        })
        .expect(201);
      expect(bigPurchase.body.loyaltyOutcome.updatedPointsBalance).toBe(100);

      // Expired reward rejected -> 400
      await request(app.getHttpServer())
        .post('/api/v1/rewards/redeem')
        .set('Authorization', `Bearer ${cashierA1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .send({
          branchId: branchA1Id,
          rewardId: rewardAExpiredId,
          customerQrCode: customer1Qr,
          idempotencyKey: `p3-exp-redeem-${ts}`,
        })
        .expect(400);

      // Cross-cafe redemption: Cafe A's reward CANNOT be redeemed at Cafe B -> 404
      await request(app.getHttpServer())
        .post('/api/v1/rewards/redeem')
        .set('Authorization', `Bearer ${ownerBToken}`)
        .set('X-Tenant-Id', tenantBId)
        .send({
          branchId: branchB1Id,
          rewardId: rewardAPointsId,
          customerId: customer1Id,
          idempotencyKey: `p3-cross-redeem-${ts}`,
        })
        .expect(404);

      // Concurrent redemption race: 100 points available, reward costs 80 points.
      // 3 simultaneous requests with DIFFERENT idempotency keys -> ONLY 1 succeeds!
      const race = await Promise.all([
        request(app.getHttpServer())
          .post('/api/v1/rewards/redeem')
          .set('Authorization', `Bearer ${cashierA1Token}`)
          .set('X-Tenant-Id', tenantAId)
          .send({
            branchId: branchA1Id,
            rewardId: rewardAPointsId,
            customerQrCode: customer1Qr,
            idempotencyKey: `p3-race-1-${ts}`,
          }),
        request(app.getHttpServer())
          .post('/api/v1/rewards/redeem')
          .set('Authorization', `Bearer ${cashierA1Token}`)
          .set('X-Tenant-Id', tenantAId)
          .send({
            branchId: branchA1Id,
            rewardId: rewardAPointsId,
            customerQrCode: customer1Qr,
            idempotencyKey: `p3-race-2-${ts}`,
          }),
        request(app.getHttpServer())
          .post('/api/v1/rewards/redeem')
          .set('Authorization', `Bearer ${cashierA1Token}`)
          .set('X-Tenant-Id', tenantAId)
          .send({
            branchId: branchA1Id,
            rewardId: rewardAPointsId,
            customerQrCode: customer1Qr,
            idempotencyKey: `p3-race-3-${ts}`,
          }),
      ]);

      const won = race.filter((r) => r.status === 201);
      const rejected = race.filter((r) => r.status === 400);
      expect(won.length).toBe(1);
      expect(rejected.length).toBe(2);

      // Balance must be exactly 20 (100 - 80), never negative
      const afterRace = await request(app.getHttpServer())
        .get(`/api/v1/loyalty/status/cafe/${cafeAId}`)
        .set('Authorization', `Bearer ${customer1Token}`)
        .expect(200);
      expect(afterRace.body.pointsWallet.currentBalance).toBe(20);

      // Refunding the 100-pt purchase after 80 pts were already redeemed triggers negative recovery balance (-80)
      await request(app.getHttpServer())
        .post(`/api/v1/purchases/${bigPurchase.body.purchase.id}/refund`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('X-Tenant-Id', tenantAId)
        .send({ reason: 'Post-redemption refund test' })
        .expect(200);

      const afterRecovery = await request(app.getHttpServer())
        .get(`/api/v1/loyalty/status/cafe/${cafeAId}`)
        .set('Authorization', `Bearer ${customer1Token}`)
        .expect(200);
      expect(afterRecovery.body.pointsWallet.currentBalance).toBe(-80);
    });
  });

  describe('4. VISITS_BASED Program (QR Visit != Qualifying Purchase)', () => {
    it('does NOT count Phase 2 QR visits as loyalty visits, tracks qualifying purchases, and redeems visit reward', async () => {
      // Perform a Phase 2 QR visit + confirmation at Cafe B
      const bQr = (
        await request(app.getHttpServer())
          .get(`/api/v1/qr/branches/${branchB1Id}`)
          .set('Authorization', `Bearer ${ownerBToken}`)
          .set('X-Tenant-Id', tenantBId)
          .expect(200)
      ).body.qrCode;

      await request(app.getHttpServer())
        .post('/api/v1/visits/start')
        .set('Authorization', `Bearer ${customer1Token}`)
        .send({ branchQrCode: bQr })
        .expect(201);

      await request(app.getHttpServer())
        .post('/api/v1/visits/confirm')
        .set('Authorization', `Bearer ${ownerBToken}`)
        .set('X-Tenant-Id', tenantBId)
        .send({ customerQrCode: customer1Qr, branchId: branchB1Id })
        .expect(200);

      // Verify loyalty qualifyingVisitsCount is STILL 0 (QR visit != purchase)
      const beforePurchases = await request(app.getHttpServer())
        .get(`/api/v1/loyalty/status/cafe/${cafeBId}`)
        .set('Authorization', `Bearer ${customer1Token}`)
        .expect(200);
      expect(beforePurchases.body.progress.qualifyingVisitsCount).toBe(0);

      // Create visit-based reward (3 qualifying purchases)
      rewardBVisitsId = (
        await request(app.getHttpServer())
          .post('/api/v1/rewards')
          .set('Authorization', `Bearer ${ownerBToken}`)
          .set('X-Tenant-Id', tenantBId)
          .send({
            cafeId: cafeBId,
            name: '4th Coffee Free',
            requiredVisits: 3,
          })
          .expect(201)
      ).body.id;

      // 3 qualifying purchases (>= 30.00 EGP) + 1 idempotent replay
      for (let i = 1; i <= 3; i++) {
        await request(app.getHttpServer())
          .post('/api/v1/purchases')
          .set('Authorization', `Bearer ${ownerBToken}`)
          .set('X-Tenant-Id', tenantBId)
          .send({
            branchId: branchB1Id,
            customerId: customer1Id,
            grossAmount: '45.00',
            idempotencyKey: `p3-visit-p-${i}-${ts}`,
          })
          .expect(201);
      }

      // Replay purchase #3 -> must NOT increment visits to 4
      await request(app.getHttpServer())
        .post('/api/v1/purchases')
        .set('Authorization', `Bearer ${ownerBToken}`)
        .set('X-Tenant-Id', tenantBId)
        .send({
          branchId: branchB1Id,
          customerId: customer1Id,
          grossAmount: '45.00',
          idempotencyKey: `p3-visit-p-3-${ts}`,
        })
        .expect(201);

      const after3 = await request(app.getHttpServer())
        .get(`/api/v1/loyalty/status/cafe/${cafeBId}`)
        .set('Authorization', `Bearer ${customer1Token}`)
        .expect(200);
      expect(after3.body.progress.qualifyingVisitsCount).toBe(3);

      // Redeem visit-based reward -> resets qualifyingVisitsCount to 0
      await request(app.getHttpServer())
        .post('/api/v1/rewards/redeem')
        .set('Authorization', `Bearer ${ownerBToken}`)
        .set('X-Tenant-Id', tenantBId)
        .send({
          branchId: branchB1Id,
          rewardId: rewardBVisitsId,
          customerId: customer1Id,
          idempotencyKey: `p3-visit-redeem-${ts}`,
        })
        .expect(201);

      const afterRedeem = await request(app.getHttpServer())
        .get(`/api/v1/loyalty/status/cafe/${cafeBId}`)
        .set('Authorization', `Bearer ${customer1Token}`)
        .expect(200);
      expect(afterRedeem.body.progress.qualifyingVisitsCount).toBe(0);
    });
  });

  describe('5. SPENDING_BASED Program & Refund Adjustments', () => {
    it('tracks cumulative spending thresholds, adjusts on refund, and redeems spending reward', async () => {
      rewardCSpendingId = (
        await request(app.getHttpServer())
          .post('/api/v1/rewards')
          .set('Authorization', `Bearer ${ownerCToken}`)
          .set('X-Tenant-Id', tenantCId)
          .send({
            cafeId: cafeCId,
            name: '100 EGP Spending Voucher',
            requiredSpending: '1000.00',
          })
          .expect(201)
      ).body.id;

      // Purchase 1: 600.00 EGP
      await request(app.getHttpServer())
        .post('/api/v1/purchases')
        .set('Authorization', `Bearer ${ownerCToken}`)
        .set('X-Tenant-Id', tenantCId)
        .send({
          branchId: branchC1Id,
          customerId: customer1Id,
          grossAmount: '600.00',
          idempotencyKey: `p3-spend-1-${ts}`,
        })
        .expect(201);

      // Purchase 2: 500.00 EGP -> total 1100.00 EGP
      const spendP2 = await request(app.getHttpServer())
        .post('/api/v1/purchases')
        .set('Authorization', `Bearer ${ownerCToken}`)
        .set('X-Tenant-Id', tenantCId)
        .send({
          branchId: branchC1Id,
          customerId: customer1Id,
          grossAmount: '500.00',
          idempotencyKey: `p3-spend-2-${ts}`,
        })
        .expect(201);
      expect(spendP2.body.loyaltyOutcome.updatedSpendingAmount).toBe('1100.00');

      // Refund Purchase 2 -> drops to 600.00 EGP -> cannot redeem 1000.00 reward
      await request(app.getHttpServer())
        .post(`/api/v1/purchases/${spendP2.body.purchase.id}/refund`)
        .set('Authorization', `Bearer ${ownerCToken}`)
        .set('X-Tenant-Id', tenantCId)
        .send({ reason: 'Order cancelled' })
        .expect(200);

      await request(app.getHttpServer())
        .post('/api/v1/rewards/redeem')
        .set('Authorization', `Bearer ${ownerCToken}`)
        .set('X-Tenant-Id', tenantCId)
        .send({
          branchId: branchC1Id,
          rewardId: rewardCSpendingId,
          customerId: customer1Id,
          idempotencyKey: `p3-spend-redeem-fail-${ts}`,
        })
        .expect(400);

      // Purchase 3: 500.00 EGP -> total 1100.00 EGP -> redeem 1000.00 reward -> 100.00 remaining
      await request(app.getHttpServer())
        .post('/api/v1/purchases')
        .set('Authorization', `Bearer ${ownerCToken}`)
        .set('X-Tenant-Id', tenantCId)
        .send({
          branchId: branchC1Id,
          customerId: customer1Id,
          grossAmount: '500.00',
          idempotencyKey: `p3-spend-3-${ts}`,
        })
        .expect(201);

      await request(app.getHttpServer())
        .post('/api/v1/rewards/redeem')
        .set('Authorization', `Bearer ${ownerCToken}`)
        .set('X-Tenant-Id', tenantCId)
        .send({
          branchId: branchC1Id,
          rewardId: rewardCSpendingId,
          customerId: customer1Id,
          idempotencyKey: `p3-spend-redeem-ok-${ts}`,
        })
        .expect(201);

      const finalC = await request(app.getHttpServer())
        .get(`/api/v1/loyalty/status/cafe/${cafeCId}`)
        .set('Authorization', `Bearer ${customer1Token}`)
        .expect(200);
      expect(finalC.body.progress.qualifyingSpendingAmount).toBe('100.00');
      // Cafe A's points balance (-80) did NOT leak into Cafe C (0)
      expect(finalC.body.pointsWallet.currentBalance).toBe(0);
    });
  });
});
