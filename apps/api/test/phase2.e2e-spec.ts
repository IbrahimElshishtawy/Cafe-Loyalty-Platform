import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { VisitEventType, VisitStatus } from '@prisma/client';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/database/prisma.service';

describe('Phase 2 — Membership, Static QR & Customer Visit Tracking E2E', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const ts = Date.now();
  const ownerAEmail = `p2-owner-a-${ts}@test.app`;
  const ownerBEmail = `p2-owner-b-${ts}@test.app`;
  const cashierA1Email = `p2-cashier-a1-${ts}@test.app`;
  const customer1Email = `p2-cust-1-${ts}@test.app`;
  const customer2Email = `p2-cust-2-${ts}@test.app`;

  let superAdminToken: string;
  let ownerAToken: string;
  let ownerBToken: string;
  let cashierA1Token: string;
  let customer1Token: string;
  let customer2Token: string;

  let customer1Id: string;
  let tenantAId: string;
  let tenantBId: string;
  let cafeAId: string;
  let cafeBId: string;
  let branchA1Id: string;
  let branchA2Id: string;
  let branchB1Id: string;

  let branchA1Qr: string;
  let branchB1Qr: string;
  let customer1Qr: string;
  let customer2Qr: string;
  let membershipA1Id: string;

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

    // Login seeded Super Admin
    const adminLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: 'admin@cafeloyalty.app', password: 'Admin123456!' })
      .expect(200);
    superAdminToken = adminLogin.body.accessToken;

    // Register test actors
    const regOwnerA = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ fullName: 'P2 Owner A', email: ownerAEmail, password: 'Password123!' })
      .expect(201);
    ownerAToken = regOwnerA.body.accessToken;

    const regOwnerB = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ fullName: 'P2 Owner B', email: ownerBEmail, password: 'Password123!' })
      .expect(201);
    ownerBToken = regOwnerB.body.accessToken;

    const regCashierA1 = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ fullName: 'P2 Cashier A1', email: cashierA1Email, password: 'Password123!' })
      .expect(201);
    cashierA1Token = regCashierA1.body.accessToken;

    const regCust1 = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ fullName: 'P2 Customer 1', email: customer1Email, password: 'Password123!' })
      .expect(201);
    customer1Token = regCust1.body.accessToken;
    customer1Id = regCust1.body.user.id;

    const regCust2 = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ fullName: 'P2 Customer 2', email: customer2Email, password: 'Password123!' })
      .expect(201);
    customer2Token = regCust2.body.accessToken;

    // Create Tenant A (growth plan so it can have 2 branches) & Tenant B
    const tA = await request(app.getHttpServer())
      .post('/api/v1/tenants')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ name: 'Tenant A Cafe', slug: `p2-tenant-a-${ts}`, planCode: 'growth' })
      .expect(201);
    tenantAId = tA.body.id;

    const tB = await request(app.getHttpServer())
      .post('/api/v1/tenants')
      .set('Authorization', `Bearer ${ownerBToken}`)
      .send({ name: 'Tenant B Cafe', slug: `p2-tenant-b-${ts}`, planCode: 'starter' })
      .expect(201);
    tenantBId = tB.body.id;

    // Create Cafes & Branches
    const cA = await request(app.getHttpServer())
      .post('/api/v1/cafes')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('X-Tenant-Id', tenantAId)
      .send({ name: 'Brew House A' })
      .expect(201);
    cafeAId = cA.body.id;

    const bA1 = await request(app.getHttpServer())
      .post(`/api/v1/cafes/${cafeAId}/branches`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('X-Tenant-Id', tenantAId)
      .send({ name: 'Branch A1' })
      .expect(201);
    branchA1Id = bA1.body.id;

    const bA2 = await request(app.getHttpServer())
      .post(`/api/v1/cafes/${cafeAId}/branches`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('X-Tenant-Id', tenantAId)
      .send({ name: 'Branch A2' })
      .expect(201);
    branchA2Id = bA2.body.id;

    // Assign Cashier A1 specifically to Branch A1
    await request(app.getHttpServer())
      .post(`/api/v1/tenants/${tenantAId}/members`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('X-Tenant-Id', tenantAId)
      .send({ identifier: cashierA1Email, role: 'CASHIER', branchId: branchA1Id })
      .expect(201);

    const cB = await request(app.getHttpServer())
      .post('/api/v1/cafes')
      .set('Authorization', `Bearer ${ownerBToken}`)
      .set('X-Tenant-Id', tenantBId)
      .send({ name: 'Espresso Lab B' })
      .expect(201);
    cafeBId = cB.body.id;

    const bB1 = await request(app.getHttpServer())
      .post(`/api/v1/cafes/${cafeBId}/branches`)
      .set('Authorization', `Bearer ${ownerBToken}`)
      .set('X-Tenant-Id', tenantBId)
      .send({ name: 'Branch B1' })
      .expect(201);
    branchB1Id = bB1.body.id;
  });

  afterAll(async () => {
    if (tenantAId) await prisma.tenant.deleteMany({ where: { id: tenantAId } });
    if (tenantBId) await prisma.tenant.deleteMany({ where: { id: tenantBId } });
    await prisma.user.deleteMany({
      where: {
        email: {
          in: [ownerAEmail, ownerBEmail, cashierA1Email, customer1Email, customer2Email],
        },
      },
    });
    await app.close();
  });

  // =========================================================================
  // 1. Static QR Tests
  // =========================================================================
  describe('Static QR Architecture', () => {
    it('issues stable, opaque Branch QR and Customer QR without exposing internal IDs or PII', async () => {
      const bQr1 = await request(app.getHttpServer())
        .get(`/api/v1/qr/branches/${branchA1Id}`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(200);

      const bQr2 = await request(app.getHttpServer())
        .get(`/api/v1/qr/branches/${branchA1Id}`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(200);

      expect(bQr1.body.qrCode).toBe(bQr2.body.qrCode);
      expect(bQr1.body.qrCode).not.toContain(branchA1Id);
      expect(bQr1.body.qrCode).not.toContain(tenantAId);
      branchA1Qr = bQr1.body.qrCode;

      const bB1QrRes = await request(app.getHttpServer())
        .get(`/api/v1/qr/branches/${branchB1Id}`)
        .set('Authorization', `Bearer ${ownerBToken}`)
        .set('X-Tenant-Id', tenantBId)
        .expect(200);
      branchB1Qr = bB1QrRes.body.qrCode;

      const cQr1 = await request(app.getHttpServer())
        .get('/api/v1/qr/me')
        .set('Authorization', `Bearer ${customer1Token}`)
        .expect(200);
      const cQr2 = await request(app.getHttpServer())
        .get('/api/v1/qr/me')
        .set('Authorization', `Bearer ${customer1Token}`)
        .expect(200);

      expect(cQr1.body.qrCode).toBe(cQr2.body.qrCode);
      expect(cQr1.body.qrCode).not.toContain(customer1Id);
      expect(cQr1.body.qrCode).not.toContain(customer1Email);
      customer1Qr = cQr1.body.qrCode;

      const c2Qr = await request(app.getHttpServer())
        .get('/api/v1/qr/me')
        .set('Authorization', `Bearer ${customer2Token}`)
        .expect(200);
      customer2Qr = c2Qr.body.qrCode;
    });

    it('reissues customer QR and invalidates the previous QR', async () => {
      const oldQr = customer1Qr;
      const reissued = await request(app.getHttpServer())
        .post('/api/v1/qr/me/reissue')
        .set('Authorization', `Bearer ${customer1Token}`)
        .expect(200);

      expect(reissued.body.qrCode).not.toBe(oldQr);
      customer1Qr = reissued.body.qrCode;

      // Old QR must fail resolution
      await request(app.getHttpServer())
        .post('/api/v1/qr/resolve-customer')
        .set('Authorization', `Bearer ${cashierA1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .send({ qrCode: oldQr, branchId: branchA1Id })
        .expect(400);

      // New QR must succeed for authorized cashier
      const resolved = await request(app.getHttpServer())
        .post('/api/v1/qr/resolve-customer')
        .set('Authorization', `Bearer ${cashierA1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .send({ qrCode: customer1Qr, branchId: branchA1Id })
        .expect(200);
      expect(resolved.body.customer.id).toBe(customer1Id);
    });

    it('rejects unauthorized customer QR resolution (wrong branch, wrong tenant, or plain customer)', async () => {
      // Cashier A1 locked to Branch A1 cannot resolve at Branch A2
      await request(app.getHttpServer())
        .post('/api/v1/qr/resolve-customer')
        .set('Authorization', `Bearer ${cashierA1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .send({ qrCode: customer1Qr, branchId: branchA2Id })
        .expect(403);

      // Plain customer cannot call resolve-customer
      await request(app.getHttpServer())
        .post('/api/v1/qr/resolve-customer')
        .set('Authorization', `Bearer ${customer2Token}`)
        .set('X-Tenant-Id', tenantAId)
        .send({ qrCode: customer1Qr, branchId: branchA1Id })
        .expect(403);

      // Invalid random QR fails with generic 400
      await request(app.getHttpServer())
        .post('/api/v1/qr/resolve-customer')
        .set('Authorization', `Bearer ${cashierA1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .send({ qrCode: 'cu_invalid_nonexistent_token_12345', branchId: branchA1Id })
        .expect(400);
    });

    it('reissues branch QR and invalidates the previous branch QR', async () => {
      const oldBranchQr = branchA1Qr;
      const reissued = await request(app.getHttpServer())
        .post(`/api/v1/qr/branches/${branchA1Id}/reissue`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(200);

      expect(reissued.body.qrCode).not.toBe(oldBranchQr);
      branchA1Qr = reissued.body.qrCode;

      // Starting a visit with revoked branch QR must fail
      await request(app.getHttpServer())
        .post('/api/v1/visits/start')
        .set('Authorization', `Bearer ${customer1Token}`)
        .send({ branchQrCode: oldBranchQr })
        .expect(400);
    });
  });

  // =========================================================================
  // 2. Membership Tests
  // =========================================================================
  describe('Memberships & Tenant Isolation', () => {
    it('joins multiple cafes, rejects duplicate membership, supports suspend/reactivate, and enforces isolation', async () => {
      // Join Cafe A via branch QR
      const mA = await request(app.getHttpServer())
        .post('/api/v1/memberships/join')
        .set('Authorization', `Bearer ${customer1Token}`)
        .send({ branchQrCode: branchA1Qr })
        .expect(201);
      membershipA1Id = mA.body.id;
      expect(mA.body.cafeId).toBe(cafeAId);

      // Duplicate join for same cafe must fail with 409
      await request(app.getHttpServer())
        .post('/api/v1/memberships/join')
        .set('Authorization', `Bearer ${customer1Token}`)
        .send({ cafeId: cafeAId })
        .expect(409);

      // Same customer joins Cafe B (multi-cafe support)
      await request(app.getHttpServer())
        .post('/api/v1/memberships/join')
        .set('Authorization', `Bearer ${customer1Token}`)
        .send({ cafeId: cafeBId })
        .expect(201);

      // Customer lists own memberships (2 cafes)
      const myMemberships = await request(app.getHttpServer())
        .get('/api/v1/memberships/me')
        .set('Authorization', `Bearer ${customer1Token}`)
        .expect(200);
      expect(myMemberships.body.meta.total).toBe(2);

      // Customer 2 cannot read Customer 1's membership details
      await request(app.getHttpServer())
        .get(`/api/v1/memberships/${membershipA1Id}`)
        .set('Authorization', `Bearer ${customer2Token}`)
        .expect(403);

      // Tenant B cannot list Cafe A's members
      await request(app.getHttpServer())
        .get(`/api/v1/memberships/cafe/${cafeAId}`)
        .set('Authorization', `Bearer ${ownerBToken}`)
        .set('X-Tenant-Id', tenantBId)
        .expect(404);

      // Owner A suspends membership -> Customer 1 cannot start visit at Cafe A
      await request(app.getHttpServer())
        .patch(`/api/v1/memberships/${membershipA1Id}/status`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('X-Tenant-Id', tenantAId)
        .send({ status: 'SUSPENDED' })
        .expect(200);

      await request(app.getHttpServer())
        .post('/api/v1/visits/start')
        .set('Authorization', `Bearer ${customer1Token}`)
        .send({ branchQrCode: branchA1Qr })
        .expect(403);

      // Reactivate membership
      await request(app.getHttpServer())
        .patch(`/api/v1/memberships/${membershipA1Id}/status`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('X-Tenant-Id', tenantAId)
        .send({ status: 'ACTIVE' })
        .expect(200);

      // Privacy consent update
      const consent = await request(app.getHttpServer())
        .put('/api/v1/memberships/consents/me')
        .set('Authorization', `Bearer ${customer1Token}`)
        .send({
          tenantId: tenantAId,
          consentType: 'ANALYTICS_TRACKING',
          isGranted: true,
        })
        .expect(200);
      expect(consent.body.isGranted).toBe(true);
    });
  });

  // =========================================================================
  // 3. Visit Lifecycle & Concurrency Tests
  // =========================================================================
  describe('Visit Lifecycle, Concurrency & Cooldown', () => {
    it('completes customer scan -> cashier confirm, rejects duplicate/wrong-branch/unauthorized confirmations, and enforces cooldown', async () => {
      // Confirming with NO pending visit must fail (404), never silently create confirmed visit
      await request(app.getHttpServer())
        .post('/api/v1/visits/confirm')
        .set('Authorization', `Bearer ${cashierA1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .send({ customerQrCode: customer1Qr, branchId: branchA1Id })
        .expect(404);

      // Customer 1 scans Branch A1 QR -> PENDING_CONFIRMATION
      const started = await request(app.getHttpServer())
        .post('/api/v1/visits/start')
        .set('Authorization', `Bearer ${customer1Token}`)
        .send({ branchQrCode: branchA1Qr })
        .expect(201);
      expect(started.body.status).toBe(VisitStatus.PENDING_CONFIRMATION);

      // Duplicate scan at same branch while pending -> 409
      await request(app.getHttpServer())
        .post('/api/v1/visits/start')
        .set('Authorization', `Bearer ${customer1Token}`)
        .send({ branchQrCode: branchA1Qr })
        .expect(409);

      // Wrong branch confirmation (Owner A at Branch A2) -> 404 (no pending visit at Branch A2)
      await request(app.getHttpServer())
        .post('/api/v1/visits/confirm')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('X-Tenant-Id', tenantAId)
        .send({ customerQrCode: customer1Qr, branchId: branchA2Id })
        .expect(404);

      // Unauthorized cashier (Tenant B owner trying Tenant A) -> 403
      await request(app.getHttpServer())
        .post('/api/v1/visits/confirm')
        .set('Authorization', `Bearer ${ownerBToken}`)
        .set('X-Tenant-Id', tenantAId)
        .send({ customerQrCode: customer1Qr, branchId: branchA1Id })
        .expect(403);

      // Concurrent confirmation race test: 3 simultaneous confirm calls -> only 1 succeeds
      const results = await Promise.all([
        request(app.getHttpServer())
          .post('/api/v1/visits/confirm')
          .set('Authorization', `Bearer ${cashierA1Token}`)
          .set('X-Tenant-Id', tenantAId)
          .send({ customerQrCode: customer1Qr, branchId: branchA1Id }),
        request(app.getHttpServer())
          .post('/api/v1/visits/confirm')
          .set('Authorization', `Bearer ${cashierA1Token}`)
          .set('X-Tenant-Id', tenantAId)
          .send({ customerQrCode: customer1Qr, branchId: branchA1Id }),
        request(app.getHttpServer())
          .post('/api/v1/visits/confirm')
          .set('Authorization', `Bearer ${cashierA1Token}`)
          .set('X-Tenant-Id', tenantAId)
          .send({ customerQrCode: customer1Qr, branchId: branchA1Id }),
      ]);

      const successes = results.filter((r) => r.status === 200);
      const failures = results.filter((r) => r.status === 404 || r.status === 409);
      expect(successes.length).toBe(1);
      expect(failures.length).toBe(2);

      // Verify exactly ONE CONFIRMED VisitEvent exists for this visit
      const confirmedEvents = await prisma.visitEvent.count({
        where: { visitId: started.body.id, eventType: VisitEventType.CONFIRMED },
      });
      expect(confirmedEvents).toBe(1);

      // Cannot cancel an already CONFIRMED visit -> 409
      await request(app.getHttpServer())
        .post(`/api/v1/visits/${started.body.id}/cancel`)
        .set('Authorization', `Bearer ${customer1Token}`)
        .send({ reason: 'Too late' })
        .expect(409);

      // Cooldown policy: starting another visit immediately at Branch A1 -> 409
      await request(app.getHttpServer())
        .post('/api/v1/visits/start')
        .set('Authorization', `Bearer ${customer1Token}`)
        .send({ branchQrCode: branchA1Qr })
        .expect(409);
    });

    it('rejects confirmation of expired and cancelled visits', async () => {
      // Customer 2 starts visit at Branch A1, then we expire it in DB
      const expVisit = await request(app.getHttpServer())
        .post('/api/v1/visits/start')
        .set('Authorization', `Bearer ${customer2Token}`)
        .send({ branchQrCode: branchA1Qr })
        .expect(201);

      await prisma.customerVisit.update({
        where: { id: expVisit.body.id },
        data: { expiresAt: new Date(Date.now() - 60_000) },
      });

      // Cashier tries to confirm expired visit -> 400
      await request(app.getHttpServer())
        .post('/api/v1/visits/confirm')
        .set('Authorization', `Bearer ${cashierA1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .send({ customerQrCode: customer2Qr, branchId: branchA1Id })
        .expect(400);

      // Customer 2 starts another visit at Branch A1 and cancels it
      const cancelVisit = await request(app.getHttpServer())
        .post('/api/v1/visits/start')
        .set('Authorization', `Bearer ${customer2Token}`)
        .send({ branchQrCode: branchA1Qr })
        .expect(201);

      await request(app.getHttpServer())
        .post(`/api/v1/visits/${cancelVisit.body.id}/cancel`)
        .set('Authorization', `Bearer ${customer2Token}`)
        .send({ reason: 'Changed mind' })
        .expect(200);

      // Cashier cannot confirm cancelled visit -> 404
      await request(app.getHttpServer())
        .post('/api/v1/visits/confirm')
        .set('Authorization', `Bearer ${cashierA1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .send({ customerQrCode: customer2Qr, branchId: branchA1Id })
        .expect(404);

      // Leave one PENDING visit for Customer 2 at Branch A1 to verify stats exclude pending
      await request(app.getHttpServer())
        .post('/api/v1/visits/start')
        .set('Authorization', `Bearer ${customer2Token}`)
        .send({ branchQrCode: branchA1Qr })
        .expect(201);
    });
  });

  // =========================================================================
  // 4. Statistics & Privacy Tests
  // =========================================================================
  describe('Visit Statistics & Privacy Isolation', () => {
    it('computes accurate cafe stats (excluding pending/expired/cancelled), customer multi-cafe stats, and SUPER_ADMIN aggregate stats', async () => {
      // Customer 1 also visits & confirms at Cafe B (Branch B1)
      await request(app.getHttpServer())
        .post('/api/v1/visits/start')
        .set('Authorization', `Bearer ${customer1Token}`)
        .send({ branchQrCode: branchB1Qr })
        .expect(201);

      await request(app.getHttpServer())
        .post('/api/v1/visits/confirm')
        .set('Authorization', `Bearer ${ownerBToken}`)
        .set('X-Tenant-Id', tenantBId)
        .send({ customerQrCode: customer1Qr, branchId: branchB1Id })
        .expect(200);

      // Cafe A stats: 4 initiated (1 confirmed C1 + 1 expired C2 + 1 cancelled C2 + 1 pending C2), ONLY 1 confirmed!
      const cafeAStats = await request(app.getHttpServer())
        .get(`/api/v1/visits/stats/cafe/${cafeAId}`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(200);

      expect(cafeAStats.body.totalInitiatedVisits).toBe(4);
      expect(cafeAStats.body.totalConfirmedVisits).toBe(1);
      expect(cafeAStats.body.uniqueCustomers).toBe(1);

      // Customer 1 personal summary: 2 confirmed visits across 2 unique cafes
      const cust1Visits = await request(app.getHttpServer())
        .get('/api/v1/visits/me')
        .set('Authorization', `Bearer ${customer1Token}`)
        .expect(200);
      expect(cust1Visits.body.summary.totalConfirmedVisits).toBe(2);
      expect(cust1Visits.body.summary.uniqueCafesVisited).toBe(2);
      expect(cust1Visits.body.summary.lastVisitAt).toBeTruthy();

      // Customer 2 sees only their own visits (0 confirmed)
      const cust2Visits = await request(app.getHttpServer())
        .get('/api/v1/visits/me')
        .set('Authorization', `Bearer ${customer2Token}`)
        .expect(200);
      expect(cust2Visits.body.summary.totalConfirmedVisits).toBe(0);
      expect(cust2Visits.body.summary.totalInitiatedVisits).toBe(3);

      // Tenant B cannot view Cafe A visits or stats
      await request(app.getHttpServer())
        .get(`/api/v1/visits/cafe/${cafeAId}`)
        .set('Authorization', `Bearer ${ownerBToken}`)
        .set('X-Tenant-Id', tenantBId)
        .expect(404);
      await request(app.getHttpServer())
        .get(`/api/v1/visits/stats/cafe/${cafeAId}`)
        .set('Authorization', `Bearer ${ownerBToken}`)
        .set('X-Tenant-Id', tenantBId)
        .expect(404);

      // Regular Cafe Owner CANNOT access platform-wide stats -> 403
      await request(app.getHttpServer())
        .get('/api/v1/visits/stats/platform')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .expect(403);

      // SUPER_ADMIN CAN access platform-wide aggregate stats
      const platformStats = await request(app.getHttpServer())
        .get('/api/v1/visits/stats/platform')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .expect(200);
      expect(platformStats.body.totalConfirmedVisits).toBeGreaterThanOrEqual(2);
      expect(platformStats.body.uniqueCustomers).toBeGreaterThanOrEqual(1);
      expect(Array.isArray(platformStats.body.visitsByCafe)).toBe(true);
    });
  });
});
