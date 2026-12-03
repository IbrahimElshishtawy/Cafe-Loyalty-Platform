import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import {
  LoyaltyProgramType,
  LoyaltyTransactionType,
} from '@prisma/client';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/database/prisma.service';

describe('Phase 3 Remediation — Security, Concurrency, Expiration & Same-Tenant Multi-Cafe E2E', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const ts = Date.now();
  const ownerEmail = `p3r-owner-${ts}@test.app`;
  const manager1Email = `p3r-mgr1-${ts}@test.app`;
  const cashier1Email = `p3r-cash1-${ts}@test.app`;
  const cashier2Email = `p3r-cash2-${ts}@test.app`;
  const cashierNoBranchEmail = `p3r-cash-nb-${ts}@test.app`;
  const customer1Email = `p3r-cust1-${ts}@test.app`;
  const customer2Email = `p3r-cust2-${ts}@test.app`;

  let ownerToken: string;
  let manager1Token: string;
  let cashier1Token: string;
  let cashier2Token: string;
  let cashierNoBranchToken: string;
  let customer1Token: string;
  let customer2Token: string;

  let customer1Id: string;
  let customer2Id: string;

  let tenantId: string;
  let cafe1Id: string;
  let cafe2Id: string;
  let branch1Id: string;
  let branch2Id: string;

  let program1Id: string;
  let program2Id: string;
  let membership1Id: string;
  let membership2Id: string;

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

    const reg = async (fullName: string, email: string) => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/register')
        .send({ fullName, email, password: 'Password123!' })
        .expect(201);
      return res.body;
    };

    ownerToken = (await reg('P3R Owner', ownerEmail)).accessToken;
    manager1Token = (await reg('P3R Manager 1', manager1Email)).accessToken;
    cashier1Token = (await reg('P3R Cashier 1', cashier1Email)).accessToken;
    cashier2Token = (await reg('P3R Cashier 2', cashier2Email)).accessToken;
    cashierNoBranchToken = (await reg('P3R Cashier NoBranch', cashierNoBranchEmail)).accessToken;

    const c1 = await reg('P3R Customer 1', customer1Email);
    customer1Token = c1.accessToken;
    customer1Id = c1.user.id;

    const c2 = await reg('P3R Customer 2', customer2Email);
    customer2Token = c2.accessToken;
    customer2Id = c2.user.id;

    // ONE tenant with TWO independent cafes (same-tenant multi-cafe scenario)
    tenantId = (
      await request(app.getHttpServer())
        .post('/api/v1/tenants')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ name: 'Multi-Cafe Hospitality Group', slug: `p3r-grp-${ts}`, planCode: 'growth' })
        .expect(201)
    ).body.id;

    cafe1Id = (
      await request(app.getHttpServer())
        .post('/api/v1/cafes')
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ name: 'Group Cafe 1 (Points)' })
        .expect(201)
    ).body.id;

    branch1Id = (
      await request(app.getHttpServer())
        .post(`/api/v1/cafes/${cafe1Id}/branches`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ name: 'Cafe 1 Branch 1' })
        .expect(201)
    ).body.id;

    cafe2Id = (
      await request(app.getHttpServer())
        .post('/api/v1/cafes')
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ name: 'Group Cafe 2 (Visits Continuous)' })
        .expect(201)
    ).body.id;

    branch2Id = (
      await request(app.getHttpServer())
        .post(`/api/v1/cafes/${cafe2Id}/branches`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ name: 'Cafe 2 Branch 1' })
        .expect(201)
    ).body.id;

    // Add staff: Manager1 -> Branch1, Cashier1 -> Branch1, Cashier2 -> Branch2, CashierNoBranch -> null
    await request(app.getHttpServer())
      .post(`/api/v1/tenants/${tenantId}/members`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('X-Tenant-Id', tenantId)
      .send({ identifier: manager1Email, role: 'MANAGER', branchId: branch1Id })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/tenants/${tenantId}/members`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('X-Tenant-Id', tenantId)
      .send({ identifier: cashier1Email, role: 'CASHIER', branchId: branch1Id })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/tenants/${tenantId}/members`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('X-Tenant-Id', tenantId)
      .send({ identifier: cashier2Email, role: 'CASHIER', branchId: branch2Id })
      .expect(201);

    // AUD-002: API now rejects creating a CASHIER without branchId (400); seed legacy DB row to keep defense-in-depth 403 assertions active
    await request(app.getHttpServer())
      .post(`/api/v1/tenants/${tenantId}/members`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('X-Tenant-Id', tenantId)
      .send({ identifier: cashierNoBranchEmail, role: 'CASHIER' })
      .expect(400);

    const cashierNoBranchUser = await prisma.user.findUniqueOrThrow({
      where: { email: cashierNoBranchEmail.toLowerCase() },
      select: { id: true },
    });
    await prisma.tenantMember.create({
      data: {
        tenantId,
        userId: cashierNoBranchUser.id,
        role: 'CASHIER',
        branchId: null,
      },
    });

    // Configure Cafe 1 (POINTS_BASED with expiry & redemption policies) and Cafe 2 (VISITS_BASED CONTINUOUS)
    program1Id = (
      await request(app.getHttpServer())
        .post('/api/v1/loyalty/programs')
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({
          cafeId: cafe1Id,
          name: 'Cafe 1 Points',
          type: LoyaltyProgramType.POINTS_BASED,
          configuration: {
            amountPerPoint: '10.00',
            pointsPerUnit: 1,
            minPurchaseAmount: '10.00',
            roundingPolicy: 'FLOOR',
            pointsExpiryDays: 10,
            minRedeemPoints: 20,
            maxRedeemPointsPerPurchase: 80,
          },
        })
        .expect(201)
    ).body.id;

    program2Id = (
      await request(app.getHttpServer())
        .post('/api/v1/loyalty/programs')
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({
          cafeId: cafe2Id,
          name: 'Cafe 2 Visits Continuous',
          type: LoyaltyProgramType.VISITS_BASED,
          configuration: {
            requiredQualifyingPurchases: 2,
            minPurchaseAmount: '20.00',
            resetPolicy: 'CONTINUOUS',
          },
        })
        .expect(201)
    ).body.id;

    // Customer 1 joins both cafes; Customer 2 joins Cafe 1
    membership1Id = (
      await request(app.getHttpServer())
        .post('/api/v1/memberships/join')
        .set('Authorization', `Bearer ${customer1Token}`)
        .send({ cafeId: cafe1Id })
        .expect(201)
    ).body.id;

    membership2Id = (
      await request(app.getHttpServer())
        .post('/api/v1/memberships/join')
        .set('Authorization', `Bearer ${customer1Token}`)
        .send({ cafeId: cafe2Id })
        .expect(201)
    ).body.id;

    await request(app.getHttpServer())
      .post('/api/v1/memberships/join')
      .set('Authorization', `Bearer ${customer2Token}`)
      .send({ cafeId: cafe1Id })
      .expect(201);
  });

  afterAll(async () => {
    if (tenantId) await prisma.tenant.deleteMany({ where: { id: tenantId } });
    await prisma.user.deleteMany({
      where: {
        email: {
          in: [
            ownerEmail,
            manager1Email,
            cashier1Email,
            cashier2Email,
            cashierNoBranchEmail,
            customer1Email,
            customer2Email,
          ],
        },
      },
    });
    await app.close();
  });

  it('C-2, H-5, M-1, M-4: enforces cafe-scoped idempotency, auth-before-replay, payload mismatch 409, staff scoping & strict decimals', async () => {
    // M-1: >2 decimal places rejected with 400
    await request(app.getHttpServer())
      .post('/api/v1/purchases')
      .set('Authorization', `Bearer ${cashier1Token}`)
      .set('X-Tenant-Id', tenantId)
      .send({
        branchId: branch1Id,
        customerId: customer1Id,
        grossAmount: '10.999',
        idempotencyKey: `p3r-dec-${ts}`,
      })
      .expect(400);

    // H-5: Branchless cashier denied on purchase
    await request(app.getHttpServer())
      .post('/api/v1/purchases')
      .set('Authorization', `Bearer ${cashierNoBranchToken}`)
      .set('X-Tenant-Id', tenantId)
      .send({
        branchId: branch1Id,
        customerId: customer1Id,
        grossAmount: '100.00',
        idempotencyKey: `p3r-nb-${ts}`,
      })
      .expect(403);

    // H-5: Branch-1 Manager denied on Cafe-2 program edit & Branch-2 purchase
    await request(app.getHttpServer())
      .patch(`/api/v1/loyalty/programs/${program2Id}`)
      .set('Authorization', `Bearer ${manager1Token}`)
      .set('X-Tenant-Id', tenantId)
      .send({ name: 'Cross-Cafe Hack' })
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/v1/purchases')
      .set('Authorization', `Bearer ${manager1Token}`)
      .set('X-Tenant-Id', tenantId)
      .send({
        branchId: branch2Id,
        customerId: customer1Id,
        grossAmount: '50.00',
        idempotencyKey: `p3r-mgr-cross-${ts}`,
      })
      .expect(403);

    // C-2: Same idempotencyKey "REC-SHARED" succeeds independently in Cafe 1 AND Cafe 2 under the same tenant
    const sharedKey = `REC-SHARED-${ts}`;
    const p1 = await request(app.getHttpServer())
      .post('/api/v1/purchases')
      .set('Authorization', `Bearer ${cashier1Token}`)
      .set('X-Tenant-Id', tenantId)
      .send({
        branchId: branch1Id,
        customerId: customer1Id,
        grossAmount: '100.00',
        idempotencyKey: sharedKey,
      })
      .expect(201);

    const p2 = await request(app.getHttpServer())
      .post('/api/v1/purchases')
      .set('Authorization', `Bearer ${cashier2Token}`)
      .set('X-Tenant-Id', tenantId)
      .send({
        branchId: branch2Id,
        customerId: customer1Id,
        grossAmount: '50.00',
        idempotencyKey: sharedKey,
      })
      .expect(201);

    expect(p1.body.purchase.id).not.toBe(p2.body.purchase.id);
    expect(p2.body.idempotentReplay).toBe(false);

    // C-2: Cashier 2 attempting Branch 1 with sharedKey must get 403 (auth BEFORE replay)
    await request(app.getHttpServer())
      .post('/api/v1/purchases')
      .set('Authorization', `Bearer ${cashier2Token}`)
      .set('X-Tenant-Id', tenantId)
      .send({
        branchId: branch1Id,
        customerId: customer1Id,
        grossAmount: '100.00',
        idempotencyKey: sharedKey,
      })
      .expect(403);

    // C-2: Cashier 1 reusing sharedKey with DIFFERENT payload -> 409 Conflict
    await request(app.getHttpServer())
      .post('/api/v1/purchases')
      .set('Authorization', `Bearer ${cashier1Token}`)
      .set('X-Tenant-Id', tenantId)
      .send({
        branchId: branch1Id,
        customerId: customer1Id,
        grossAmount: '250.00',
        idempotencyKey: sharedKey,
      })
      .expect(409);

    // M-4: Cashier 1 cannot read Branch 2's purchase or Cafe 2's membership, CAN read Cafe 1's membership
    await request(app.getHttpServer())
      .get(`/api/v1/purchases/${p2.body.purchase.id}`)
      .set('Authorization', `Bearer ${cashier1Token}`)
      .set('X-Tenant-Id', tenantId)
      .expect(403);

    await request(app.getHttpServer())
      .get(`/api/v1/memberships/${membership2Id}`)
      .set('Authorization', `Bearer ${cashier1Token}`)
      .set('X-Tenant-Id', tenantId)
      .expect(403);

    await request(app.getHttpServer())
      .get(`/api/v1/memberships/${membership1Id}`)
      .set('Authorization', `Bearer ${cashier1Token}`)
      .set('X-Tenant-Id', tenantId)
      .expect(200);
  });

  it('C-1, C-3, H-4, M-3: enforces FIFO points expiration, purchaseId ownership, redemption policies & reward validation', async () => {
    // M-3: validFrom > validUntil rejected (400); wrong reward type for linked program rejected (400)
    await request(app.getHttpServer())
      .post('/api/v1/rewards')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('X-Tenant-Id', tenantId)
      .send({
        cafeId: cafe1Id,
        name: 'Bad Dates',
        pointsRequired: 30,
        validFrom: '2027-02-01T00:00:00.000Z',
        validUntil: '2027-01-01T00:00:00.000Z',
      })
      .expect(400);

    await request(app.getHttpServer())
      .post('/api/v1/rewards')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('X-Tenant-Id', tenantId)
      .send({
        cafeId: cafe1Id,
        loyaltyProgramId: program1Id,
        name: 'Visits Reward On Points Program',
        requiredVisits: 3,
      })
      .expect(400);

    // Create rewards at Cafe 1: small (10 pts < minRedeemPoints 20), standard (50 pts), and cap-test (45 pts)
    const smallRewardId = (
      await request(app.getHttpServer())
        .post('/api/v1/rewards')
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({
          cafeId: cafe1Id,
          loyaltyProgramId: program1Id,
          name: 'Too Small 10pt Reward',
          pointsRequired: 10,
        })
        .expect(201)
    ).body.id;

    // M-3: Cannot update pointsRequired to 0 on points-only reward
    await request(app.getHttpServer())
      .patch(`/api/v1/rewards/${smallRewardId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('X-Tenant-Id', tenantId)
      .send({ pointsRequired: 0 })
      .expect(400);

    const reward50Id = (
      await request(app.getHttpServer())
        .post('/api/v1/rewards')
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({
          cafeId: cafe1Id,
          loyaltyProgramId: program1Id,
          name: '50pt Coffee',
          pointsRequired: 50,
        })
        .expect(201)
    ).body.id;

    // Customer 1 currently has 10 pts from earlier 100.00 purchase at Cafe 1.
    // Earn 50 pts (we will backdate to expired) + 30 pts (expires in 5d) + 40 pts (expires in 30d).
    const pExp = await request(app.getHttpServer())
      .post('/api/v1/purchases')
      .set('Authorization', `Bearer ${cashier1Token}`)
      .set('X-Tenant-Id', tenantId)
      .send({
        branchId: branch1Id,
        customerId: customer1Id,
        grossAmount: '500.00',
        idempotencyKey: `p3r-exp-50-${ts}`,
      })
      .expect(201);

    const pSoon = await request(app.getHttpServer())
      .post('/api/v1/purchases')
      .set('Authorization', `Bearer ${cashier1Token}`)
      .set('X-Tenant-Id', tenantId)
      .send({
        branchId: branch1Id,
        customerId: customer1Id,
        grossAmount: '300.00',
        idempotencyKey: `p3r-soon-30-${ts}`,
      })
      .expect(201);

    // Backdate pExp bucket to expired yesterday; pSoon bucket to expire in 2 days
    await prisma.loyaltyPointBucket.updateMany({
      where: { purchaseId: pExp.body.purchase.id },
      data: { expiresAt: new Date(Date.now() - 86_400_000) },
    });
    await prisma.loyaltyPointBucket.updateMany({
      where: { purchaseId: pSoon.body.purchase.id },
      data: { expiresAt: new Date(Date.now() + 2 * 86_400_000) },
    });

    // C-1: Before any write, GET /loyalty/status excludes the 50 expired pts (10 + 30 = 40 available)
    const statusBefore = await request(app.getHttpServer())
      .get(`/api/v1/loyalty/status/cafe/${cafe1Id}`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .expect(200);
    expect(statusBefore.body.pointsWallet.currentBalance).toBe(40);

    // C-1: Redeeming 50 pts must FAIL (400) because only 40 unexpired pts remain!
    await request(app.getHttpServer())
      .post('/api/v1/rewards/redeem')
      .set('Authorization', `Bearer ${cashier1Token}`)
      .set('X-Tenant-Id', tenantId)
      .send({
        branchId: branch1Id,
        rewardId: reward50Id,
        customerId: customer1Id,
        idempotencyKey: `p3r-redeem-fail-exp-${ts}`,
      })
      .expect(400);

    // H-4: minRedeemPoints (20) rejects 10-pt reward
    await request(app.getHttpServer())
      .post('/api/v1/rewards/redeem')
      .set('Authorization', `Bearer ${cashier1Token}`)
      .set('X-Tenant-Id', tenantId)
      .send({
        branchId: branch1Id,
        rewardId: smallRewardId,
        customerId: customer1Id,
        idempotencyKey: `p3r-min-redeem-${ts}`,
      })
      .expect(400);

    // Earn 40 more pts -> 80 unexpired pts (10 + 30 + 40). Also test C-3 cross-cafe purchaseId rejection
    const pLater = await request(app.getHttpServer())
      .post('/api/v1/purchases')
      .set('Authorization', `Bearer ${cashier1Token}`)
      .set('X-Tenant-Id', tenantId)
      .send({
        branchId: branch1Id,
        customerId: customer1Id,
        grossAmount: '400.00',
        idempotencyKey: `p3r-later-40-${ts}`,
      })
      .expect(201);

    // Verify EXPIRE ledger entry was appended during pLater settlement
    const expireTxCount = await prisma.loyaltyTransaction.count({
      where: {
        cafeId: cafe1Id,
        customerId: customer1Id,
        transactionType: LoyaltyTransactionType.EXPIRE,
      },
    });
    expect(expireTxCount).toBe(1);

    // C-3: Passing Cafe 1's purchaseId when redeeming at Cafe 2 -> 404
    const cafe2RewardId = (
      await request(app.getHttpServer())
        .post('/api/v1/rewards')
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({
          cafeId: cafe2Id,
          loyaltyProgramId: program2Id,
          name: 'Cafe 2 Continuous Milestone',
          requiredVisits: 2,
        })
        .expect(201)
    ).body.id;

    await request(app.getHttpServer())
      .post('/api/v1/rewards/redeem')
      .set('Authorization', `Bearer ${cashier2Token}`)
      .set('X-Tenant-Id', tenantId)
      .send({
        branchId: branch2Id,
        rewardId: cafe2RewardId,
        customerId: customer1Id,
        purchaseId: pLater.body.purchase.id, // belongs to Cafe 1!
        idempotencyKey: `p3r-cross-pid-${ts}`,
      })
      .expect(404);

    // H-4: maxRedeemPointsPerPurchase (80): redeem 50 pts on pLater (ok), then 50 more on same pLater -> 400!
    await request(app.getHttpServer())
      .post('/api/v1/rewards/redeem')
      .set('Authorization', `Bearer ${cashier1Token}`)
      .set('X-Tenant-Id', tenantId)
      .send({
        branchId: branch1Id,
        rewardId: reward50Id,
        customerId: customer1Id,
        purchaseId: pLater.body.purchase.id,
        idempotencyKey: `p3r-max-1-${ts}`,
      })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/rewards/redeem')
      .set('Authorization', `Bearer ${cashier1Token}`)
      .set('X-Tenant-Id', tenantId)
      .send({
        branchId: branch1Id,
        rewardId: reward50Id,
        customerId: customer1Id,
        purchaseId: pLater.body.purchase.id,
        idempotencyKey: `p3r-max-2-${ts}`,
      })
      .expect(400);

    // H-4: VISITS_BASED CONTINUOUS preserves qualifyingVisitsCount on redeem
    await request(app.getHttpServer())
      .post('/api/v1/purchases')
      .set('Authorization', `Bearer ${cashier2Token}`)
      .set('X-Tenant-Id', tenantId)
      .send({
        branchId: branch2Id,
        customerId: customer1Id,
        grossAmount: '40.00',
        idempotencyKey: `p3r-c2-v2-${ts}`,
      })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/v1/rewards/redeem')
      .set('Authorization', `Bearer ${cashier2Token}`)
      .set('X-Tenant-Id', tenantId)
      .send({
        branchId: branch2Id,
        rewardId: cafe2RewardId,
        customerId: customer1Id,
        idempotencyKey: `p3r-c2-cont-redeem-${ts}`,
      })
      .expect(201);

    const statusC2 = await request(app.getHttpServer())
      .get(`/api/v1/loyalty/status/cafe/${cafe2Id}`)
      .set('Authorization', `Bearer ${customer1Token}`)
      .expect(200);
    expect(statusC2.body.progress.qualifyingVisitsCount).toBe(2);
  });

  it('H-1, H-2, H-3, M-2: handles concurrent first purchases, maxRedemptionsPerCustomer race, refund idempotency, negative recovery & optimistic program locking', async () => {
    // H-3: Concurrent first purchases on brand-new Customer 2 (no LoyaltyAccount yet)
    const [fp1, fp2] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/v1/purchases')
        .set('Authorization', `Bearer ${cashier1Token}`)
        .set('X-Tenant-Id', tenantId)
        .send({
          branchId: branch1Id,
          customerId: customer2Id,
          grossAmount: '150.00',
          idempotencyKey: `p3r-first-1-${ts}`,
        }),
      request(app.getHttpServer())
        .post('/api/v1/purchases')
        .set('Authorization', `Bearer ${cashier1Token}`)
        .set('X-Tenant-Id', tenantId)
        .send({
          branchId: branch1Id,
          customerId: customer2Id,
          grossAmount: '150.00',
          idempotencyKey: `p3r-first-2-${ts}`,
        }),
    ]);

    expect(fp1.status).toBe(201);
    expect(fp2.status).toBe(201);

    // Verify exact monotonic balanceAfter [15, 30]
    const c2Ledger = await prisma.loyaltyTransaction.findMany({
      where: { cafeId: cafe1Id, customerId: customer2Id },
      orderBy: { createdAt: 'asc' },
    });
    expect(c2Ledger.map((t) => t.balanceAfter)).toEqual([15, 30]);

    // Earn 170 more pts -> Customer 2 has 200 pts
    const bigC2 = await request(app.getHttpServer())
      .post('/api/v1/purchases')
      .set('Authorization', `Bearer ${cashier1Token}`)
      .set('X-Tenant-Id', tenantId)
      .send({
        branchId: branch1Id,
        customerId: customer2Id,
        grossAmount: '1700.00',
        idempotencyKey: `p3r-c2-big-${ts}`,
      })
      .expect(201);

    // H-2: maxRedemptionsPerCustomer = 1 under 3 concurrent requests -> ONLY 1 succeeds
    const cappedRewardId = (
      await request(app.getHttpServer())
        .post('/api/v1/rewards')
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({
          cafeId: cafe1Id,
          loyaltyProgramId: program1Id,
          name: 'One-Time 50pt Promo',
          pointsRequired: 50,
          maxRedemptionsPerCustomer: 1,
        })
        .expect(201)
    ).body.id;

    const capRace = await Promise.all([
      request(app.getHttpServer())
        .post('/api/v1/rewards/redeem')
        .set('Authorization', `Bearer ${cashier1Token}`)
        .set('X-Tenant-Id', tenantId)
        .send({
          branchId: branch1Id,
          rewardId: cappedRewardId,
          customerId: customer2Id,
          idempotencyKey: `p3r-cap-1-${ts}`,
        }),
      request(app.getHttpServer())
        .post('/api/v1/rewards/redeem')
        .set('Authorization', `Bearer ${cashier1Token}`)
        .set('X-Tenant-Id', tenantId)
        .send({
          branchId: branch1Id,
          rewardId: cappedRewardId,
          customerId: customer2Id,
          idempotencyKey: `p3r-cap-2-${ts}`,
        }),
      request(app.getHttpServer())
        .post('/api/v1/rewards/redeem')
        .set('Authorization', `Bearer ${cashier1Token}`)
        .set('X-Tenant-Id', tenantId)
        .send({
          branchId: branch1Id,
          rewardId: cappedRewardId,
          customerId: customer2Id,
          idempotencyKey: `p3r-cap-3-${ts}`,
        }),
    ]);

    expect(capRace.filter((r) => r.status === 201).length).toBe(1);
    expect(capRace.filter((r) => r.status === 400).length).toBe(2);

    // M-2: Refund idempotency + negative balance recovery back to positive
    // Customer 2 has 150 pts; refunding bigC2 (-170) drops balance to -20
    const refKey = `p3r-ref-idem-${ts}`;
    await request(app.getHttpServer())
      .post(`/api/v1/purchases/${bigC2.body.purchase.id}/refund`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('X-Tenant-Id', tenantId)
      .send({ reason: 'Refund test', idempotencyKey: refKey })
      .expect(200);

    // Retry with SAME refund idempotencyKey -> 200 idempotent replay (no duplicate reversal)
    await request(app.getHttpServer())
      .post(`/api/v1/purchases/${bigC2.body.purchase.id}/refund`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('X-Tenant-Id', tenantId)
      .send({ reason: 'Refund test', idempotencyKey: refKey })
      .expect(200);

    const negStatus = await request(app.getHttpServer())
      .get(`/api/v1/loyalty/status/cafe/${cafe1Id}`)
      .set('Authorization', `Bearer ${customer2Token}`)
      .expect(200);
    expect(negStatus.body.pointsWallet.currentBalance).toBe(-20);

    // Earn 50 pts -> pays down -20 deficit, recovers to +30, bucket remaining = 30!
    await request(app.getHttpServer())
      .post('/api/v1/purchases')
      .set('Authorization', `Bearer ${cashier1Token}`)
      .set('X-Tenant-Id', tenantId)
      .send({
        branchId: branch1Id,
        customerId: customer2Id,
        grossAmount: '500.00',
        idempotencyKey: `p3r-recover-${ts}`,
      })
      .expect(201);

    const recoveredStatus = await request(app.getHttpServer())
      .get(`/api/v1/loyalty/status/cafe/${cafe1Id}`)
      .set('Authorization', `Bearer ${customer2Token}`)
      .expect(200);
    expect(recoveredStatus.body.pointsWallet.currentBalance).toBe(30);

    // H-1: Concurrent updateProgram -> 1 succeeds (200), 1 gets 409 Conflict (never 500)
    const progRace = await Promise.all([
      request(app.getHttpServer())
        .patch(`/api/v1/loyalty/programs/${program1Id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ name: 'Race Update A' }),
      request(app.getHttpServer())
        .patch(`/api/v1/loyalty/programs/${program1Id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ name: 'Race Update B' }),
    ]);

    expect(progRace.filter((r) => r.status === 200).length).toBe(1);
    expect(progRace.filter((r) => r.status === 409).length).toBe(1);

    // Program Type Transition: POINTS_BASED -> VISITS_BASED -> SPENDING_BASED with confirmTypeChange=true
    const toVisits = await request(app.getHttpServer())
      .patch(`/api/v1/loyalty/programs/${program1Id}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('X-Tenant-Id', tenantId)
      .send({
        type: LoyaltyProgramType.VISITS_BASED,
        confirmTypeChange: true,
        configuration: { requiredQualifyingPurchases: 4, minPurchaseAmount: '20.00' },
      })
      .expect(200);
    expect(toVisits.body.type).toBe(LoyaltyProgramType.VISITS_BASED);

    const toSpending = await request(app.getHttpServer())
      .patch(`/api/v1/loyalty/programs/${program1Id}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('X-Tenant-Id', tenantId)
      .send({
        type: LoyaltyProgramType.SPENDING_BASED,
        confirmTypeChange: true,
        configuration: { spendingThreshold: '500.00', minPurchaseAmount: '20.00' },
      })
      .expect(200);
    expect(toSpending.body.type).toBe(LoyaltyProgramType.SPENDING_BASED);

    // Historical Customer 2 points balance (+30) is STILL preserved untouched!
    const afterTransition = await request(app.getHttpServer())
      .get(`/api/v1/loyalty/status/cafe/${cafe1Id}`)
      .set('Authorization', `Bearer ${customer2Token}`)
      .expect(200);
    expect(afterTransition.body.pointsWallet.currentBalance).toBe(30);
  });
});
