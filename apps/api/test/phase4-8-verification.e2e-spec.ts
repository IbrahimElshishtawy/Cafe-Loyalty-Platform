import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/database/prisma.service';

describe('Phase 4.8 Remediation — Full Regression Matrix E2E (PostgreSQL 16)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const ts = Date.now();
  const pass = 'Audit48Pass!2026';
  const createdTenantIds: string[] = [];
  const createdUserIds: string[] = [];

  async function registerUser(fullName: string, email: string) {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ fullName, email, password: pass })
      .expect(201);
    createdUserIds.push(res.body.user.id);
    return {
      accessToken: res.body.accessToken as string,
      refreshToken: res.body.refreshToken as string,
      userId: res.body.user.id as string,
      cookies: ((res.headers['set-cookie'] as unknown as string[]) || []),
      csrfToken: res.headers['x-csrf-token'] as string,
    };
  }

  async function assertFullAccountingReconciliation(
    cafeId: string,
    customerId: string,
  ) {
    const account = await prisma.loyaltyAccount.findUniqueOrThrow({
      where: { cafeId_customerId: { cafeId, customerId } },
    });
    const buckets = await prisma.loyaltyPointBucket.findMany({
      where: { loyaltyAccountId: account.id },
      orderBy: { createdAt: 'asc' },
    });
    const allocations = await prisma.loyaltyPointAllocation.findMany({
      where: { loyaltyAccountId: account.id },
      orderBy: { createdAt: 'asc' },
    });
    const txAgg = await prisma.loyaltyTransaction.aggregate({
      where: { loyaltyAccountId: account.id },
      _sum: { points: true },
    });

    const now = new Date();
    const unexpiredRemSum = buckets
      .filter((b) => b.remainingPoints > 0 && (!b.expiresAt || b.expiresAt > now))
      .reduce((s, b) => s + b.remainingPoints, 0);

    // 1. Account balance & explicit deficit invariants
    expect(account.pointsBalance).toBe(txAgg._sum.points ?? 0);
    expect(account.outstandingDeficit).toBe(Math.max(0, -account.pointsBalance));
    expect(unexpiredRemSum).toBe(Math.max(0, account.pointsBalance));

    // 2. Per-bucket exact conservation + allocation reconciliation
    for (const b of buckets) {
      expect(
        b.remainingPoints +
          b.redeemedPoints +
          b.expiredPoints +
          b.refundedPoints +
          b.offsetPoints +
          b.absorbedDeficitPoints,
      ).toBe(b.initialPoints);

      const bucketAllocs = allocations.filter((a) => a.bucketId === b.id);
      const sumByType = (t: string) =>
        bucketAllocs
          .filter((a) => a.allocationType === t)
          .reduce((s, a) => s + a.points, 0);

      expect(sumByType('REDEEM')).toBe(b.redeemedPoints);
      expect(sumByType('EXPIRE')).toBe(b.expiredPoints);
      expect(sumByType('REFUND_OWN')).toBe(b.refundedPoints);
      expect(sumByType('REFUND_OFFSET')).toBe(b.offsetPoints);
      expect(sumByType('DEFICIT_ABSORB')).toBe(b.absorbedDeficitPoints);
    }

    return { account, buckets, allocations };
  }

  beforeAll(async () => {
    process.env.THROTTLE_LIMIT = '10000';
    process.env.THROTTLE_AUTH_REGISTER_LIMIT = '1000';
    process.env.THROTTLE_AUTH_LOGIN_LIMIT = '1000';
    process.env.THROTTLE_AUTH_REFRESH_LIMIT = '1000';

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
    await prisma.rateLimitEntry.deleteMany({});
  }, 30000);

  afterAll(async () => {
    if (createdTenantIds.length > 0) {
      await prisma.tenant.deleteMany({ where: { id: { in: createdTenantIds } } });
    }
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    await prisma.rateLimitEntry.deleteMany({});
    delete process.env.THROTTLE_LIMIT;
    delete process.env.THROTTLE_AUTH_REGISTER_LIMIT;
    delete process.env.THROTTLE_AUTH_LOGIN_LIMIT;
    delete process.env.THROTTLE_AUTH_REFRESH_LIMIT;
    await prisma.$disconnect();
    await app.close();
  }, 30000);

  // ==========================================================================
  // SECTION A: LOYALTY ACCOUNTING & ALLOCATION RECONCILIATION (V47-001)
  // ==========================================================================
  describe('A. Loyalty Accounting & Relational Allocation Ledger (V47-001)', () => {
    let owner: Awaited<ReturnType<typeof registerUser>>;
    let tenantId: string;
    let cafeId: string;
    let branchId: string;
    let programId: string;
    let reward100Id: string;
    let reward40Id: string;

    beforeAll(async () => {
      owner = await registerUser('Acc48 Owner', `acc48-o-${ts}@test.app`);
      tenantId = (
        await request(app.getHttpServer())
          .post('/api/v1/tenants')
          .set('Authorization', `Bearer ${owner.accessToken}`)
          .send({ name: `Acc48 ${ts}`, slug: `acc48-${ts}`, planCode: 'pro' })
          .expect(201)
      ).body.id;
      createdTenantIds.push(tenantId);

      cafeId = (
        await request(app.getHttpServer())
          .post('/api/v1/cafes')
          .set('Authorization', `Bearer ${owner.accessToken}`)
          .set('X-Tenant-Id', tenantId)
          .send({ name: 'Acc48 Cafe' })
          .expect(201)
      ).body.id;

      branchId = (
        await request(app.getHttpServer())
          .post(`/api/v1/cafes/${cafeId}/branches`)
          .set('Authorization', `Bearer ${owner.accessToken}`)
          .set('X-Tenant-Id', tenantId)
          .send({ name: 'Acc48 Branch' })
          .expect(201)
      ).body.id;

      programId = (
        await request(app.getHttpServer())
          .post('/api/v1/loyalty/programs')
          .set('Authorization', `Bearer ${owner.accessToken}`)
          .set('X-Tenant-Id', tenantId)
          .send({
            cafeId,
            name: 'Points 1:1',
            type: 'POINTS_BASED',
            configuration: {
              amountPerPoint: '1.00',
              pointsPerUnit: 1,
              minPurchaseAmount: '0.00',
              roundingPolicy: 'FLOOR',
              pointsExpiryDays: 30,
              minRedeemPoints: 10,
              currency: 'EGP',
            },
          })
          .expect(201)
      ).body.id;

      reward100Id = (
        await request(app.getHttpServer())
          .post('/api/v1/rewards')
          .set('Authorization', `Bearer ${owner.accessToken}`)
          .set('X-Tenant-Id', tenantId)
          .send({ cafeId, loyaltyProgramId: programId, name: 'R100', pointsRequired: 100 })
          .expect(201)
      ).body.id;

      reward40Id = (
        await request(app.getHttpServer())
          .post('/api/v1/rewards')
          .set('Authorization', `Bearer ${owner.accessToken}`)
          .set('X-Tenant-Id', tenantId)
          .send({ cafeId, loyaltyProgramId: programId, name: 'R40', pointsRequired: 40 })
          .expect(201)
      ).body.id;
    }, 30000);

    it('reconciles P1(+100), P2(+100), Redeem(100 from B1), Refund P1 (offset B2), Refund P2 (deficit 100), Earn P3(+150, absorb 100)', async () => {
      const cust = await registerUser('Acc48 6Step', `acc48-6s-${ts}@test.app`);
      await request(app.getHttpServer())
        .post('/api/v1/memberships/join')
        .set('Authorization', `Bearer ${cust.accessToken}`)
        .send({ cafeId, branchId })
        .expect(201);

      const p1 = (
        await request(app.getHttpServer())
          .post('/api/v1/purchases')
          .set('Authorization', `Bearer ${owner.accessToken}`)
          .set('X-Tenant-Id', tenantId)
          .send({ branchId, customerId: cust.userId, grossAmount: '100.00', idempotencyKey: `6s-p1-${ts}` })
          .expect(201)
      ).body.purchase;

      const p2 = (
        await request(app.getHttpServer())
          .post('/api/v1/purchases')
          .set('Authorization', `Bearer ${owner.accessToken}`)
          .set('X-Tenant-Id', tenantId)
          .send({ branchId, customerId: cust.userId, grossAmount: '100.00', idempotencyKey: `6s-p2-${ts}` })
          .expect(201)
      ).body.purchase;

      // Redeem 100 -> consumes B1
      await request(app.getHttpServer())
        .post('/api/v1/rewards/redeem')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ branchId, rewardId: reward100Id, customerId: cust.userId, idempotencyKey: `6s-r1-${ts}` })
        .expect(201);

      // Refund P1 -> offsets 100 from B2
      await request(app.getHttpServer())
        .post(`/api/v1/purchases/${p1.id}/refund`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ reason: 'Refund P1', idempotencyKey: `6s-ref1-${ts}` })
        .expect(200);

      // Refund P2 -> creates unrecoveredDeficit = 100
      await request(app.getHttpServer())
        .post(`/api/v1/purchases/${p2.id}/refund`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ reason: 'Refund P2', idempotencyKey: `6s-ref2-${ts}` })
        .expect(200);

      let rec = await assertFullAccountingReconciliation(cafeId, cust.userId);
      expect(rec.account.pointsBalance).toBe(-100);
      expect(rec.account.outstandingDeficit).toBe(100);

      const b1 = rec.buckets.find((b) => b.purchaseId === p1.id)!;
      const b2 = rec.buckets.find((b) => b.purchaseId === p2.id)!;
      expect(b1.redeemedPoints).toBe(100);
      expect(b1.remainingPoints).toBe(0);
      expect(b2.offsetPoints).toBe(100);
      expect(b2.remainingPoints).toBe(0);

      const ref2Tx = await prisma.loyaltyTransaction.findFirstOrThrow({
        where: { purchaseId: p2.id, transactionType: 'REFUND' },
      });
      expect((ref2Tx.metadata as any).unrecoveredDeficit).toBe(100);
      expect((ref2Tx.metadata as any).outstandingDeficitAfter).toBe(100);

      // Future earn P3 (+150) absorbs 100 deficit -> 50 remaining
      const p3 = (
        await request(app.getHttpServer())
          .post('/api/v1/purchases')
          .set('Authorization', `Bearer ${owner.accessToken}`)
          .set('X-Tenant-Id', tenantId)
          .send({ branchId, customerId: cust.userId, grossAmount: '150.00', idempotencyKey: `6s-p3-${ts}` })
          .expect(201)
      ).body.purchase;

      rec = await assertFullAccountingReconciliation(cafeId, cust.userId);
      expect(rec.account.pointsBalance).toBe(50);
      expect(rec.account.outstandingDeficit).toBe(0);
      const b3 = rec.buckets.find((b) => b.purchaseId === p3.id)!;
      expect(b3.absorbedDeficitPoints).toBe(100);
      expect(b3.remainingPoints).toBe(50);
    });

    it('handles refund before redemption (REFUND_OWN), partial redeem + partial expire + refund, and multiple expiry FIFO order', async () => {
      const cust = await registerUser('Acc48 FIFO', `acc48-fifo-${ts}@test.app`);
      await request(app.getHttpServer())
        .post('/api/v1/memberships/join')
        .set('Authorization', `Bearer ${cust.accessToken}`)
        .send({ cafeId, branchId })
        .expect(201);

      // Refund before redemption -> REFUND_OWN allocation
      const pOwn = (
        await request(app.getHttpServer())
          .post('/api/v1/purchases')
          .set('Authorization', `Bearer ${owner.accessToken}`)
          .set('X-Tenant-Id', tenantId)
          .send({ branchId, customerId: cust.userId, grossAmount: '50.00', idempotencyKey: `own-p-${ts}` })
          .expect(201)
      ).body.purchase;

      await request(app.getHttpServer())
        .post(`/api/v1/purchases/${pOwn.id}/refund`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ reason: 'Before redeem', idempotencyKey: `own-ref-${ts}` })
        .expect(200);

      let rec = await assertFullAccountingReconciliation(cafeId, cust.userId);
      expect(rec.buckets.find((b) => b.purchaseId === pOwn.id)!.refundedPoints).toBe(50);

      // Multiple expiration dates FIFO: P_late expires in 60d, P_early expires in 5d -> redeem 40 consumes P_early first
      const pLate = (
        await request(app.getHttpServer())
          .post('/api/v1/purchases')
          .set('Authorization', `Bearer ${owner.accessToken}`)
          .set('X-Tenant-Id', tenantId)
          .send({ branchId, customerId: cust.userId, grossAmount: '100.00', idempotencyKey: `fifo-late-${ts}` })
          .expect(201)
      ).body.purchase;

      const pEarly = (
        await request(app.getHttpServer())
          .post('/api/v1/purchases')
          .set('Authorization', `Bearer ${owner.accessToken}`)
          .set('X-Tenant-Id', tenantId)
          .send({ branchId, customerId: cust.userId, grossAmount: '100.00', idempotencyKey: `fifo-early-${ts}` })
          .expect(201)
      ).body.purchase;

      await prisma.loyaltyPointBucket.updateMany({
        where: { purchaseId: pLate.id },
        data: { expiresAt: new Date(Date.now() + 60 * 86400_000) },
      });
      await prisma.loyaltyPointBucket.updateMany({
        where: { purchaseId: pEarly.id },
        data: { expiresAt: new Date(Date.now() + 5 * 86400_000) },
      });

      await request(app.getHttpServer())
        .post('/api/v1/rewards/redeem')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ branchId, rewardId: reward40Id, customerId: cust.userId, idempotencyKey: `fifo-r40-${ts}` })
        .expect(201);

      rec = await assertFullAccountingReconciliation(cafeId, cust.userId);
      expect(rec.buckets.find((b) => b.purchaseId === pEarly.id)!.redeemedPoints).toBe(40);
      expect(rec.buckets.find((b) => b.purchaseId === pLate.id)!.redeemedPoints).toBe(0);

      // Expire remaining 60 of pEarly, then refund pEarly -> only the 40 non-expired points reverse (offset from pLate)
      await prisma.loyaltyPointBucket.updateMany({
        where: { purchaseId: pEarly.id },
        data: { expiresAt: new Date(Date.now() - 60_000) },
      });

      await request(app.getHttpServer())
        .post(`/api/v1/purchases/${pEarly.id}/refund`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ reason: 'After partial expire', idempotencyKey: `fifo-ref-early-${ts}` })
        .expect(200);

      rec = await assertFullAccountingReconciliation(cafeId, cust.userId);
      expect(rec.account.pointsBalance).toBe(60);
      expect(rec.buckets.find((b) => b.purchaseId === pEarly.id)!.expiredPoints).toBe(60);
      expect(rec.buckets.find((b) => b.purchaseId === pLate.id)!.offsetPoints).toBe(40);
      expect(rec.buckets.find((b) => b.purchaseId === pLate.id)!.remainingPoints).toBe(60);
    });

    it('handles concurrent refunds (same & different purchases) racing with expiration and earning', async () => {
      const cust = await registerUser('Acc48 Race', `acc48-race-${ts}@test.app`);
      await request(app.getHttpServer())
        .post('/api/v1/memberships/join')
        .set('Authorization', `Bearer ${cust.accessToken}`)
        .send({ cafeId, branchId })
        .expect(201);

      const p1 = (
        await request(app.getHttpServer())
          .post('/api/v1/purchases')
          .set('Authorization', `Bearer ${owner.accessToken}`)
          .set('X-Tenant-Id', tenantId)
          .send({ branchId, customerId: cust.userId, grossAmount: '100.00', idempotencyKey: `race-p1-${ts}` })
          .expect(201)
      ).body.purchase;

      const p2 = (
        await request(app.getHttpServer())
          .post('/api/v1/purchases')
          .set('Authorization', `Bearer ${owner.accessToken}`)
          .set('X-Tenant-Id', tenantId)
          .send({ branchId, customerId: cust.userId, grossAmount: '100.00', idempotencyKey: `race-p2-${ts}` })
          .expect(201)
      ).body.purchase;

      // Force p1 bucket expiration right before concurrent race
      await prisma.loyaltyPointBucket.updateMany({
        where: { purchaseId: p1.id },
        data: { expiresAt: new Date(Date.now() - 5_000) },
      });

      const [ref1a, ref1b, ref2, earn3] = await Promise.all([
        request(app.getHttpServer())
          .post(`/api/v1/purchases/${p1.id}/refund`)
          .set('Authorization', `Bearer ${owner.accessToken}`)
          .set('X-Tenant-Id', tenantId)
          .send({ reason: 'Race 1A', idempotencyKey: `race-r1a-${ts}` }),
        request(app.getHttpServer())
          .post(`/api/v1/purchases/${p1.id}/refund`)
          .set('Authorization', `Bearer ${owner.accessToken}`)
          .set('X-Tenant-Id', tenantId)
          .send({ reason: 'Race 1B', idempotencyKey: `race-r1b-${ts}` }),
        request(app.getHttpServer())
          .post(`/api/v1/purchases/${p2.id}/refund`)
          .set('Authorization', `Bearer ${owner.accessToken}`)
          .set('X-Tenant-Id', tenantId)
          .send({ reason: 'Race 2', idempotencyKey: `race-r2-${ts}` }),
        request(app.getHttpServer())
          .post('/api/v1/purchases')
          .set('Authorization', `Bearer ${owner.accessToken}`)
          .set('X-Tenant-Id', tenantId)
          .send({ branchId, customerId: cust.userId, grossAmount: '50.00', idempotencyKey: `race-p3-${ts}` }),
      ]);

      expect([ref1a.status, ref1b.status].sort()).toEqual([200, 409]);
      expect(ref2.status).toBe(200);
      expect(earn3.status).toBe(201);

      const rec = await assertFullAccountingReconciliation(cafeId, cust.userId);
      expect(rec.account.pointsBalance).toBe(50);
    });
  });

  // ==========================================================================
  // SECTION B: AUTHENTICATION & REFRESH TOKEN FAMILIES (V47-003)
  // ==========================================================================
  describe('B. Refresh Token Families, Concurrency & Replay Isolation (V47-003)', () => {
    it('isolates device families: replay in Family A revokes Family A only, leaving Family B active', async () => {
      const u = await registerUser('Fam Iso User', `fam-iso-${ts}@test.app`);
      // Login from Device B to establish a second independent token family
      const devB = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ identifier: `fam-iso-${ts}@test.app`, password: pass, deviceInfo: 'Device B' })
        .expect(200);

      // Rotate Family A once: T_A0 -> T_A1
      const rotA = await request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: u.refreshToken })
        .expect(200);

      // Wait past the 250ms concurrent-race grace window, then sequentially replay T_A0 -> triggers family-scoped reuse detection (401)
      await new Promise((r) => setTimeout(r, 300));
      await request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: u.refreshToken })
        .expect(401);

      // T_A1 (same family) MUST now be revoked
      await request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: rotA.body.refreshToken })
        .expect(401);

      // Device B's token (independent family) MUST still refresh successfully!
      await request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: devB.body.refreshToken })
        .expect(200);
    });

    it('rejects deleted user, revoked token, and expired token refreshes', async () => {
      const uDel = await registerUser('Del Ref User', `del-ref-${ts}@test.app`);
      await prisma.user.update({
        where: { id: uDel.userId },
        data: { deletedAt: new Date(), status: 'DELETED' },
      });
      await request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: uDel.refreshToken })
        .expect(401);

      const uExp = await registerUser('Exp Ref User', `exp-ref-${ts}@test.app`);
      await prisma.refreshToken.updateMany({
        where: { userId: uExp.userId },
        data: { expiresAt: new Date(Date.now() - 60_000) },
      });
      await request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: uExp.refreshToken })
        .expect(401);

      const uRev = await registerUser('Rev Ref User', `rev-ref-${ts}@test.app`);
      await request(app.getHttpServer())
        .post('/api/v1/auth/logout')
        .set('Authorization', `Bearer ${uRev.accessToken}`)
        .send({ refreshToken: uRev.refreshToken })
        .expect(200);
      await request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: uRev.refreshToken })
        .expect(401);
    });
  });

  // ==========================================================================
  // SECTION C & D: AUTHORIZATION, BRANCH ISOLATION & REWARDS CONCURRENCY
  // ==========================================================================
  describe('C & D. Multi-Tenant/Branch Isolation (V47-006) & Rewards Concurrency (V47-004, AUD-016, AUD-019)', () => {
    let t1Owner: Awaited<ReturnType<typeof registerUser>>;
    let t2Owner: Awaited<ReturnType<typeof registerUser>>;
    let wideMgr: Awaited<ReturnType<typeof registerUser>>;
    let branchMgr: Awaited<ReturnType<typeof registerUser>>;
    let cashier: Awaited<ReturnType<typeof registerUser>>;
    let cust: Awaited<ReturnType<typeof registerUser>>;

    let t1Id: string;
    let t2Id: string;
    let c1: string;
    let c2: string;
    let c1b1: string;
    let c1b2: string;
    let c2b1: string;
    let progId: string;
    let rewardMax1Id: string;
    let rewardBelowMinId: string;

    beforeAll(async () => {
      t1Owner = await registerUser('Iso48 T1O', `iso48-t1o-${ts}@test.app`);
      t2Owner = await registerUser('Iso48 T2O', `iso48-t2o-${ts}@test.app`);
      wideMgr = await registerUser('Iso48 WM', `iso48-wm-${ts}@test.app`);
      branchMgr = await registerUser('Iso48 BM', `iso48-bm-${ts}@test.app`);
      cashier = await registerUser('Iso48 CS', `iso48-cs-${ts}@test.app`);
      cust = await registerUser('Iso48 CU', `iso48-cu-${ts}@test.app`);

      t1Id = (
        await request(app.getHttpServer())
          .post('/api/v1/tenants')
          .set('Authorization', `Bearer ${t1Owner.accessToken}`)
          .send({ name: `Iso48 T1 ${ts}`, slug: `iso48-t1-${ts}`, planCode: 'pro' })
          .expect(201)
      ).body.id;
      createdTenantIds.push(t1Id);

      t2Id = (
        await request(app.getHttpServer())
          .post('/api/v1/tenants')
          .set('Authorization', `Bearer ${t2Owner.accessToken}`)
          .send({ name: `Iso48 T2 ${ts}`, slug: `iso48-t2-${ts}`, planCode: 'pro' })
          .expect(201)
      ).body.id;
      createdTenantIds.push(t2Id);

      c1 = (await request(app.getHttpServer()).post('/api/v1/cafes').set('Authorization', `Bearer ${t1Owner.accessToken}`).set('X-Tenant-Id', t1Id).send({ name: 'C1' }).expect(201)).body.id;
      c2 = (await request(app.getHttpServer()).post('/api/v1/cafes').set('Authorization', `Bearer ${t1Owner.accessToken}`).set('X-Tenant-Id', t1Id).send({ name: 'C2' }).expect(201)).body.id;
      c1b1 = (await request(app.getHttpServer()).post(`/api/v1/cafes/${c1}/branches`).set('Authorization', `Bearer ${t1Owner.accessToken}`).set('X-Tenant-Id', t1Id).send({ name: 'C1B1' }).expect(201)).body.id;
      c1b2 = (await request(app.getHttpServer()).post(`/api/v1/cafes/${c1}/branches`).set('Authorization', `Bearer ${t1Owner.accessToken}`).set('X-Tenant-Id', t1Id).send({ name: 'C1B2' }).expect(201)).body.id;
      c2b1 = (await request(app.getHttpServer()).post(`/api/v1/cafes/${c2}/branches`).set('Authorization', `Bearer ${t1Owner.accessToken}`).set('X-Tenant-Id', t1Id).send({ name: 'C2B1' }).expect(201)).body.id;

      await request(app.getHttpServer()).post(`/api/v1/tenants/${t1Id}/members`).set('Authorization', `Bearer ${t1Owner.accessToken}`).set('X-Tenant-Id', t1Id).send({ identifier: `iso48-wm-${ts}@test.app`, role: 'MANAGER' }).expect(201);
      await request(app.getHttpServer()).post(`/api/v1/tenants/${t1Id}/members`).set('Authorization', `Bearer ${t1Owner.accessToken}`).set('X-Tenant-Id', t1Id).send({ identifier: `iso48-bm-${ts}@test.app`, role: 'MANAGER', branchId: c1b1 }).expect(201);
      await request(app.getHttpServer()).post(`/api/v1/tenants/${t1Id}/members`).set('Authorization', `Bearer ${t1Owner.accessToken}`).set('X-Tenant-Id', t1Id).send({ identifier: `iso48-cs-${ts}@test.app`, role: 'CASHIER', branchId: c1b1 }).expect(201);

      progId = (
        await request(app.getHttpServer())
          .post('/api/v1/loyalty/programs')
          .set('Authorization', `Bearer ${t1Owner.accessToken}`)
          .set('X-Tenant-Id', t1Id)
          .send({
            cafeId: c1,
            name: 'C1 Points',
            type: 'POINTS_BASED',
            configuration: {
              amountPerPoint: '1.00',
              pointsPerUnit: 1,
              minPurchaseAmount: '0.00',
              roundingPolicy: 'FLOOR',
              pointsExpiryDays: 30,
              minRedeemPoints: 50,
              currency: 'EGP',
            },
          })
          .expect(201)
      ).body.id;

      rewardMax1Id = (
        await request(app.getHttpServer())
          .post('/api/v1/rewards')
          .set('Authorization', `Bearer ${t1Owner.accessToken}`)
          .set('X-Tenant-Id', t1Id)
          .send({ cafeId: c1, loyaltyProgramId: progId, name: 'Max1', pointsRequired: 50, maxRedemptionsPerCustomer: 1 })
          .expect(201)
      ).body.id;

      rewardBelowMinId = (
        await request(app.getHttpServer())
          .post('/api/v1/rewards')
          .set('Authorization', `Bearer ${t1Owner.accessToken}`)
          .set('X-Tenant-Id', t1Id)
          .send({ cafeId: c1, loyaltyProgramId: progId, name: 'BelowMin', pointsRequired: 20 })
          .expect(201)
      ).body.id;

      await request(app.getHttpServer()).post('/api/v1/memberships/join').set('Authorization', `Bearer ${cust.accessToken}`).send({ cafeId: c1, branchId: c1b2 }).expect(201);
      await request(app.getHttpServer()).post('/api/v1/purchases').set('Authorization', `Bearer ${t1Owner.accessToken}`).set('X-Tenant-Id', t1Id).send({ branchId: c1b2, customerId: cust.userId, grossAmount: '300.00', idempotencyKey: `iso48-p1-${ts}` }).expect(201);
      await request(app.getHttpServer()).post('/api/v1/rewards/redeem').set('Authorization', `Bearer ${t1Owner.accessToken}`).set('X-Tenant-Id', t1Id).send({ branchId: c1b2, rewardId: rewardMax1Id, customerId: cust.userId, idempotencyKey: `iso48-red-b2-${ts}` }).expect(201);
    }, 30000);

    it('AUD-015 & V47-006: enforces strict branch isolation for branch manager and cashier while preserving tenant-wide manager access', async () => {
      // Branch Manager (C1B1) ONLY sees C1B1 in GET /cafes/C1/branches and GET /cafes/C1
      const bmBranches = await request(app.getHttpServer())
        .get(`/api/v1/cafes/${c1}/branches`)
        .set('Authorization', `Bearer ${branchMgr.accessToken}`)
        .set('X-Tenant-Id', t1Id)
        .expect(200);
      expect(bmBranches.body.data.map((b: any) => b.id)).toEqual([c1b1]);

      const bmCafe = await request(app.getHttpServer())
        .get(`/api/v1/cafes/${c1}`)
        .set('Authorization', `Bearer ${branchMgr.accessToken}`)
        .set('X-Tenant-Id', t1Id)
        .expect(200);
      expect(bmCafe.body.branches.map((b: any) => b.id)).toEqual([c1b1]);

      // Tenant-wide Manager sees BOTH branches and BOTH cafes
      const wmBranches = await request(app.getHttpServer())
        .get(`/api/v1/cafes/${c1}/branches`)
        .set('Authorization', `Bearer ${wideMgr.accessToken}`)
        .set('X-Tenant-Id', t1Id)
        .expect(200);
      expect(wmBranches.body.data.length).toBe(2);

      // Cashier (C1B1) and Branch Manager (C1B1) DO NOT see C1B2's redemption in GET /rewards/redemptions/cafe/C1
      const csReds = await request(app.getHttpServer())
        .get(`/api/v1/rewards/redemptions/cafe/${c1}`)
        .set('Authorization', `Bearer ${cashier.accessToken}`)
        .set('X-Tenant-Id', t1Id)
        .expect(200);
      expect(csReds.body.data.length).toBe(0);

      const bmReds = await request(app.getHttpServer())
        .get(`/api/v1/rewards/redemptions/cafe/${c1}`)
        .set('Authorization', `Bearer ${branchMgr.accessToken}`)
        .set('X-Tenant-Id', t1Id)
        .expect(200);
      expect(bmReds.body.data.length).toBe(0);

      // Tenant-wide manager sees C1B2's redemption
      const wmReds = await request(app.getHttpServer())
        .get(`/api/v1/rewards/redemptions/cafe/${c1}`)
        .set('Authorization', `Bearer ${wideMgr.accessToken}`)
        .set('X-Tenant-Id', t1Id)
        .expect(200);
      expect(wmReds.body.data.length).toBe(1);

      // Cross-tenant & cross-cafe checks
      await request(app.getHttpServer())
        .get(`/api/v1/cafes/${c1}`)
        .set('Authorization', `Bearer ${t2Owner.accessToken}`)
        .set('X-Tenant-Id', t2Id)
        .expect(404);
      await request(app.getHttpServer())
        .get(`/api/v1/cafes/${c2}`)
        .set('Authorization', `Bearer ${branchMgr.accessToken}`)
        .set('X-Tenant-Id', t1Id)
        .expect(403);
      expect(c2b1).toBeDefined();
    });

    it('AUD-016 & V47-004: validates eligibility (maxRedemptions, minRedeemPoints), rejects INACTIVE/ARCHIVED programs, and handles concurrent membership suspension', async () => {
      // Customer available rewards MUST show isEligible: false for exhausted Max1 and BelowMin
      const avail = await request(app.getHttpServer())
        .get(`/api/v1/rewards/available/cafe/${c1}`)
        .set('Authorization', `Bearer ${cust.accessToken}`)
        .expect(200);
      const max1Entry = avail.body.find((r: any) => r.id === rewardMax1Id);
      const belowMinEntry = avail.body.find((r: any) => r.id === rewardBelowMinId);
      expect(max1Entry.isEligible).toBe(false);
      expect(belowMinEntry.isEligible).toBe(false);

      // Create an eligible 50-pt reward for program-status and concurrent suspension tests
      const r50 = (
        await request(app.getHttpServer())
          .post('/api/v1/rewards')
          .set('Authorization', `Bearer ${t1Owner.accessToken}`)
          .set('X-Tenant-Id', t1Id)
          .send({ cafeId: c1, loyaltyProgramId: progId, name: 'R50', pointsRequired: 50 })
          .expect(201)
      ).body.id;

      // Deactivate program -> redemption MUST fail with 400
      await request(app.getHttpServer())
        .patch(`/api/v1/loyalty/programs/${progId}/status`)
        .set('Authorization', `Bearer ${t1Owner.accessToken}`)
        .set('X-Tenant-Id', t1Id)
        .send({ status: 'INACTIVE' })
        .expect(200);

      await request(app.getHttpServer())
        .post('/api/v1/rewards/redeem')
        .set('Authorization', `Bearer ${t1Owner.accessToken}`)
        .set('X-Tenant-Id', t1Id)
        .send({ branchId: c1b1, rewardId: r50, customerId: cust.userId, idempotencyKey: `inact-red-${ts}` })
        .expect(400);

      // Archive program -> redemption MUST also fail with 400
      await request(app.getHttpServer())
        .patch(`/api/v1/loyalty/programs/${progId}/status`)
        .set('Authorization', `Bearer ${t1Owner.accessToken}`)
        .set('X-Tenant-Id', t1Id)
        .send({ status: 'ARCHIVED' })
        .expect(200);

      await request(app.getHttpServer())
        .post('/api/v1/rewards/redeem')
        .set('Authorization', `Bearer ${t1Owner.accessToken}`)
        .set('X-Tenant-Id', t1Id)
        .send({ branchId: c1b1, rewardId: r50, customerId: cust.userId, idempotencyKey: `arch-red-${ts}` })
        .expect(400);

      // Re-activate program
      await request(app.getHttpServer())
        .patch(`/api/v1/loyalty/programs/${progId}/status`)
        .set('Authorization', `Bearer ${t1Owner.accessToken}`)
        .set('X-Tenant-Id', t1Id)
        .send({ status: 'ACTIVE' })
        .expect(200);

      // Concurrent membership suspension vs redemption & purchase
      const membership = await prisma.membership.findUniqueOrThrow({
        where: { cafeId_customerId: { cafeId: c1, customerId: cust.userId } },
      });

      const [suspRes, redRaceRes] = await Promise.all([
        request(app.getHttpServer())
          .patch(`/api/v1/memberships/${membership.id}/status`)
          .set('Authorization', `Bearer ${t1Owner.accessToken}`)
          .set('X-Tenant-Id', t1Id)
          .send({ status: 'SUSPENDED' }),
        request(app.getHttpServer())
          .post('/api/v1/rewards/redeem')
          .set('Authorization', `Bearer ${t1Owner.accessToken}`)
          .set('X-Tenant-Id', t1Id)
          .send({ branchId: c1b1, rewardId: r50, customerId: cust.userId, idempotencyKey: `susp-race-${ts}` }),
      ]);
      expect(suspRes.status).toBe(200);
      expect([201, 403]).toContain(redRaceRes.status);

      // Once suspended, both redemption AND purchase MUST return 403
      await request(app.getHttpServer())
        .post('/api/v1/rewards/redeem')
        .set('Authorization', `Bearer ${t1Owner.accessToken}`)
        .set('X-Tenant-Id', t1Id)
        .send({ branchId: c1b1, rewardId: r50, customerId: cust.userId, idempotencyKey: `after-susp-r-${ts}` })
        .expect(403);

      await request(app.getHttpServer())
        .post('/api/v1/purchases')
        .set('Authorization', `Bearer ${t1Owner.accessToken}`)
        .set('X-Tenant-Id', t1Id)
        .send({ branchId: c1b1, customerId: cust.userId, grossAmount: '25.00', idempotencyKey: `after-susp-p-${ts}` })
        .expect(403);

      // Suspended cafe blocks staff reward/branch creation & customer available rewards (AUD-019)
      await request(app.getHttpServer())
        .patch(`/api/v1/cafes/${c1}`)
        .set('Authorization', `Bearer ${t1Owner.accessToken}`)
        .set('X-Tenant-Id', t1Id)
        .send({ status: 'SUSPENDED' })
        .expect(200);

      await request(app.getHttpServer())
        .post('/api/v1/rewards')
        .set('Authorization', `Bearer ${t1Owner.accessToken}`)
        .set('X-Tenant-Id', t1Id)
        .send({ cafeId: c1, name: 'Blocked', pointsRequired: 50 })
        .expect(403);

      await request(app.getHttpServer())
        .post(`/api/v1/cafes/${c1}/branches`)
        .set('Authorization', `Bearer ${t1Owner.accessToken}`)
        .set('X-Tenant-Id', t1Id)
        .send({ name: 'Blocked Branch' })
        .expect(403);

      // Soft-deleted tenant blocks customer joinCafe (AUD-019)
      const cT2 = (
        await request(app.getHttpServer())
          .post('/api/v1/cafes')
          .set('Authorization', `Bearer ${t2Owner.accessToken}`)
          .set('X-Tenant-Id', t2Id)
          .send({ name: 'T2 Cafe' })
          .expect(201)
      ).body.id;

      await prisma.tenant.update({
        where: { id: t2Id },
        data: { deletedAt: new Date() },
      });

      await request(app.getHttpServer())
        .post('/api/v1/memberships/join')
        .set('Authorization', `Bearer ${cust.accessToken}`)
        .send({ cafeId: cT2 })
        .expect(403);
    });
  });

  // ==========================================================================
  // SECTION E: SECURITY — CSRF (AUD-013) & HEALTH PROBES
  // ==========================================================================
  describe('E. Security: CSRF Protection (AUD-013) & Liveness/Readiness Probes', () => {
    it('AUD-013: blocks cookie refresh without CSRF even when fake Authorization: Bearer header is attached, and accepts valid cookie + CSRF', async () => {
      const u = await registerUser('CSRF48 User', `csrf48-${ts}@test.app`);
      const cookieHeader = u.cookies.map((c) => c.split(';')[0]).join('; ');

      // 1. Cookie refresh without CSRF -> 403
      await request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .set('Cookie', cookieHeader)
        .send({})
        .expect(403);

      // 2. Cookie refresh with fake Authorization: Bearer and NO CSRF -> MUST STILL BE 403
      await request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .set('Cookie', cookieHeader)
        .set('Authorization', 'Bearer completely-fake-token')
        .send({})
        .expect(403);

      // 3. Cookie refresh with invalid CSRF token -> 403
      await request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .set('Cookie', cookieHeader)
        .set('X-CSRF-Token', 'wrong-csrf-token')
        .send({})
        .expect(403);

      // 4. Cookie refresh with valid CSRF token -> 200
      await request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .set('Cookie', cookieHeader)
        .set('X-CSRF-Token', u.csrfToken)
        .send({})
        .expect(200);
    });

    it('exposes separate /health/live and /health/ready endpoints', async () => {
      const live = await request(app.getHttpServer())
        .get('/api/v1/health/live')
        .expect(200);
      expect(live.body.probe).toBe('liveness');

      const ready = await request(app.getHttpServer())
        .get('/api/v1/health/ready')
        .expect(200);
      expect(ready.body.probe).toBe('readiness');
      expect(ready.body.database).toBe('connected');
    });
  });
});
