import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/database/prisma.service';

describe('Phase 4.6 Remediation — AUD-001 through AUD-012 Security & Concurrency E2E', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const ts = Date.now();
  const pass = 'Audit46Pass!2026';

  async function registerUser(
    fullName: string,
    email: string,
    phone?: string,
  ): Promise<{ accessToken: string; refreshToken: string; userId: string }> {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ fullName, email, phone, password: pass })
      .expect(201);
    return {
      accessToken: res.body.accessToken,
      refreshToken: res.body.refreshToken,
      userId: res.body.user.id,
    };
  }

  beforeAll(async () => {
    // Allow sufficient register calls for fixture setup while keeping login throttle strict for AUD-012 test
    process.env.THROTTLE_AUTH_REGISTER_LIMIT = '100';
    process.env.THROTTLE_AUTH_LOGIN_LIMIT = '5';
    process.env.THROTTLE_AUTH_LOGIN_TTL_MS = '60000';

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
    await prisma.rateLimitEntry.deleteMany({});
    delete process.env.THROTTLE_AUTH_REGISTER_LIMIT;
    delete process.env.THROTTLE_AUTH_LOGIN_LIMIT;
    delete process.env.THROTTLE_AUTH_LOGIN_TTL_MS;
    await prisma.$disconnect();
    await app.close();
  });

  // ==========================================================================
  // AUD-001: Atomic Refresh Token Rotation & Concurrency
  // ==========================================================================
  describe('AUD-001: Atomic refresh token rotation under concurrency', () => {
    it('prevents concurrent refresh requests from minting two active refresh chains and enforces reuse detection', async () => {
      const user = await registerUser('Refresh Race User', `aud001-a-${ts}@test.app`);

      // 2 concurrent refresh requests with the exact same refresh token
      const [r1, r2] = await Promise.all([
        request(app.getHttpServer())
          .post('/api/v1/auth/refresh')
          .send({ refreshToken: user.refreshToken }),
        request(app.getHttpServer())
          .post('/api/v1/auth/refresh')
          .send({ refreshToken: user.refreshToken }),
      ]);

      const statuses = [r1.status, r2.status].sort();
      expect(statuses).toEqual([200, 409]);

      // Winning concurrent refresh must leave exactly 1 active usable token (no parallel chains, no silent invalidation)
      const activeTokens = await prisma.refreshToken.findMany({
        where: { userId: user.userId, revokedAt: null },
      });
      expect(activeTokens.length).toBe(1);

      const winner = r1.status === 200 ? r1 : r2;
      await request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: winner.body.refreshToken })
        .expect(200);
    });

    it('handles 5 concurrent refresh requests atomically without creating parallel chains', async () => {
      const user = await registerUser('Refresh Burst User', `aud001-b-${ts}@test.app`);

      const responses = await Promise.all(
        Array.from({ length: 5 }, () =>
          request(app.getHttpServer())
            .post('/api/v1/auth/refresh')
            .send({ refreshToken: user.refreshToken }),
        ),
      );

      const okCount = responses.filter((r) => r.status === 200).length;
      const conflictCount = responses.filter((r) => r.status === 409).length;
      expect(okCount).toBe(1);
      expect(conflictCount).toBe(4);

      const activeTokens = await prisma.refreshToken.findMany({
        where: { userId: user.userId, revokedAt: null },
      });
      expect(activeTokens.length).toBe(1);

      const winner = responses.find((r) => r.status === 200)!;
      await request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: winner.body.refreshToken })
        .expect(200);
    });

    it('normal sequential rotation leaves exactly 1 active token and sequential reuse revokes all sessions', async () => {
      const user = await registerUser('Refresh Seq User', `aud001-c-${ts}@test.app`);

      const rotated = await request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: user.refreshToken })
        .expect(200);

      expect(rotated.body.refreshToken).toBeDefined();
      const activeAfterRotate = await prisma.refreshToken.findMany({
        where: { userId: user.userId, revokedAt: null },
      });
      expect(activeAfterRotate.length).toBe(1);

      // Wait past the 250ms concurrent-race grace window, then replay old token -> triggers family reuse revocation
      await new Promise((r) => setTimeout(r, 300));
      await request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: user.refreshToken })
        .expect(401);

      const activeAfterReuse = await prisma.refreshToken.findMany({
        where: { userId: user.userId, revokedAt: null },
      });
      expect(activeAfterReuse.length).toBe(0);
    });
  });

  // ==========================================================================
  // AUD-002, AUD-003, AUD-004, AUD-005, AUD-006, AUD-007: RBAC & Isolation
  // ==========================================================================
  describe('AUD-002 to AUD-007: RBAC, Cafe/Branch Isolation, QR Read-Only, Visits & Suspended Tenants', () => {
    let owner1: { accessToken: string; userId: string };
    let owner2: { accessToken: string; userId: string };
    let mgrBranch1: { accessToken: string; userId: string };
    let cashierB1: { accessToken: string; userId: string };
    let cashierNullBranch: { accessToken: string; userId: string };
    let extraUser1: { accessToken: string; userId: string };
    let extraUser2: { accessToken: string; userId: string };
    let customer: { accessToken: string; userId: string };

    let tenantId: string;
    let cafe1Id: string;
    let cafe2Id: string;
    let branch1Id: string;
    let branch2Id: string;
    let cafe2BranchId: string;

    beforeAll(async () => {
      owner1 = await registerUser('Owner One', `aud-rbac-o1-${ts}@test.app`);
      owner2 = await registerUser('Owner Two', `aud-rbac-o2-${ts}@test.app`);
      mgrBranch1 = await registerUser('Mgr B1', `aud-rbac-m1-${ts}@test.app`);
      cashierB1 = await registerUser('Cashier B1', `aud-rbac-c1-${ts}@test.app`);
      cashierNullBranch = await registerUser('Cashier Null', `aud-rbac-cn-${ts}@test.app`);
      extraUser1 = await registerUser('Extra One', `aud-rbac-e1-${ts}@test.app`);
      extraUser2 = await registerUser('Extra Two', `aud-rbac-e2-${ts}@test.app`);
      customer = await registerUser('Cust RBAC', `aud-rbac-cu-${ts}@test.app`);

      tenantId = (
        await request(app.getHttpServer())
          .post('/api/v1/tenants')
          .set('Authorization', `Bearer ${owner1.accessToken}`)
          .send({ name: `AUD RBAC Tenant ${ts}`, slug: `aud-rbac-${ts}`, planCode: 'pro' })
          .expect(201)
      ).body.id;

      cafe1Id = (
        await request(app.getHttpServer())
          .post('/api/v1/cafes')
          .set('Authorization', `Bearer ${owner1.accessToken}`)
          .set('X-Tenant-Id', tenantId)
          .send({ name: 'AUD Cafe 1' })
          .expect(201)
      ).body.id;

      cafe2Id = (
        await request(app.getHttpServer())
          .post('/api/v1/cafes')
          .set('Authorization', `Bearer ${owner1.accessToken}`)
          .set('X-Tenant-Id', tenantId)
          .send({ name: 'AUD Cafe 2' })
          .expect(201)
      ).body.id;

      branch1Id = (
        await request(app.getHttpServer())
          .post(`/api/v1/cafes/${cafe1Id}/branches`)
          .set('Authorization', `Bearer ${owner1.accessToken}`)
          .set('X-Tenant-Id', tenantId)
          .send({ name: 'Cafe1 Branch1' })
          .expect(201)
      ).body.id;

      branch2Id = (
        await request(app.getHttpServer())
          .post(`/api/v1/cafes/${cafe1Id}/branches`)
          .set('Authorization', `Bearer ${owner1.accessToken}`)
          .set('X-Tenant-Id', tenantId)
          .send({ name: 'Cafe1 Branch2' })
          .expect(201)
      ).body.id;

      cafe2BranchId = (
        await request(app.getHttpServer())
          .post(`/api/v1/cafes/${cafe2Id}/branches`)
          .set('Authorization', `Bearer ${owner1.accessToken}`)
          .set('X-Tenant-Id', tenantId)
          .send({ name: 'Cafe2 Branch1' })
          .expect(201)
      ).body.id;

      // Add branch-assigned manager for branch1 & cashier for branch1
      await request(app.getHttpServer())
        .post(`/api/v1/tenants/${tenantId}/members`)
        .set('Authorization', `Bearer ${owner1.accessToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ identifier: `aud-rbac-m1-${ts}@test.app`, role: 'MANAGER', branchId: branch1Id })
        .expect(201);

      await request(app.getHttpServer())
        .post(`/api/v1/tenants/${tenantId}/members`)
        .set('Authorization', `Bearer ${owner1.accessToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ identifier: `aud-rbac-c1-${ts}@test.app`, role: 'CASHIER', branchId: branch1Id })
        .expect(201);

      // Seed legacy null-branch cashier directly in DB to verify runtime defense-in-depth
      await prisma.tenantMember.create({
        data: {
          tenantId,
          userId: cashierNullBranch.userId,
          role: 'CASHIER',
          branchId: null,
        },
      });
    }, 30000);

    it('AUD-002: prevents branch-assigned MANAGER escalation, enforces CASHIER branchId, and enforces concurrent maxStaff quota', async () => {
      // Branch manager CANNOT add tenant-wide MANAGER (403)
      await request(app.getHttpServer())
        .post(`/api/v1/tenants/${tenantId}/members`)
        .set('Authorization', `Bearer ${mgrBranch1.accessToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ identifier: `aud-rbac-e1-${ts}@test.app`, role: 'MANAGER' })
        .expect(403);

      // Branch manager CANNOT add CASHIER to another branch (403)
      await request(app.getHttpServer())
        .post(`/api/v1/tenants/${tenantId}/members`)
        .set('Authorization', `Bearer ${mgrBranch1.accessToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ identifier: `aud-rbac-e1-${ts}@test.app`, role: 'CASHIER', branchId: branch2Id })
        .expect(403);

      // OWNER cannot add CASHIER without branchId (400)
      await request(app.getHttpServer())
        .post(`/api/v1/tenants/${tenantId}/members`)
        .set('Authorization', `Bearer ${owner1.accessToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ identifier: `aud-rbac-e1-${ts}@test.app`, role: 'CASHIER' })
        .expect(400);

      // Branch manager CAN add CASHIER to own branch (201)
      await request(app.getHttpServer())
        .post(`/api/v1/tenants/${tenantId}/members`)
        .set('Authorization', `Bearer ${mgrBranch1.accessToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ identifier: `aud-rbac-e1-${ts}@test.app`, role: 'CASHIER', branchId: branch1Id })
        .expect(201);

      // Concurrent maxStaff quota enforcement on a starter tenant (maxStaff = 5, owner = 1, 4 seats left)
      const qOwner = await registerUser('Quota Owner', `aud-quota-o-${ts}@test.app`);
      const qTenantId = (
        await request(app.getHttpServer())
          .post('/api/v1/tenants')
          .set('Authorization', `Bearer ${qOwner.accessToken}`)
          .send({ name: `Quota Tenant ${ts}`, slug: `aud-quota-${ts}`, planCode: 'starter' })
          .expect(201)
      ).body.id;

      const qUsers = await Promise.all(
        Array.from({ length: 6 }, (_, i) =>
          registerUser(`QStaff ${i}`, `aud-quota-s${i}-${ts}@test.app`),
        ),
      );

      const results = await Promise.all(
        qUsers.map((_, i) =>
          request(app.getHttpServer())
            .post(`/api/v1/tenants/${qTenantId}/members`)
            .set('Authorization', `Bearer ${qOwner.accessToken}`)
            .set('X-Tenant-Id', qTenantId)
            .send({ identifier: `aud-quota-s${i}-${ts}@test.app`, role: 'MANAGER' }),
        ),
      );

      const createdCount = results.filter((r) => r.status === 201).length;
      const deniedCount = results.filter((r) => r.status === 403).length;
      expect(createdCount).toBe(4);
      expect(deniedCount).toBe(2);

      const totalMembers = await prisma.tenantMember.count({
        where: { tenantId: qTenantId },
      });
      expect(totalMembers).toBe(5);
    }, 20000);

    it('AUD-003: protects last active OWNER sequentially and under concurrent demotion', async () => {
      const owner1Member = await prisma.tenantMember.findUniqueOrThrow({
        where: { tenantId_userId: { tenantId, userId: owner1.userId } },
      });

      // Single active OWNER cannot demote or suspend themselves (409)
      await request(app.getHttpServer())
        .patch(`/api/v1/tenants/${tenantId}/members/${owner1Member.id}`)
        .set('Authorization', `Bearer ${owner1.accessToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ role: 'MANAGER' })
        .expect(409);

      await request(app.getHttpServer())
        .patch(`/api/v1/tenants/${tenantId}/members/${owner1Member.id}`)
        .set('Authorization', `Bearer ${owner1.accessToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ status: 'SUSPENDED' })
        .expect(409);

      // Add a second active OWNER
      const owner2Member = (
        await request(app.getHttpServer())
          .post(`/api/v1/tenants/${tenantId}/members`)
          .set('Authorization', `Bearer ${owner1.accessToken}`)
          .set('X-Tenant-Id', tenantId)
          .send({ identifier: `aud-rbac-o2-${ts}@test.app`, role: 'OWNER' })
          .expect(201)
      ).body;

      // Concurrent demotion of both owners: exactly one succeeds (200) and one fails (409)
      const [d1, d2] = await Promise.all([
        request(app.getHttpServer())
          .patch(`/api/v1/tenants/${tenantId}/members/${owner1Member.id}`)
          .set('Authorization', `Bearer ${owner1.accessToken}`)
          .set('X-Tenant-Id', tenantId)
          .send({ role: 'MANAGER' }),
        request(app.getHttpServer())
          .patch(`/api/v1/tenants/${tenantId}/members/${owner2Member.id}`)
          .set('Authorization', `Bearer ${owner2.accessToken}`)
          .set('X-Tenant-Id', tenantId)
          .send({ role: 'MANAGER' }),
      ]);

      expect([d1.status, d2.status].sort()).toEqual([200, 409]);

      const remainingOwners = await prisma.tenantMember.count({
        where: { tenantId, role: 'OWNER', status: 'ACTIVE' },
      });
      expect(remainingOwners).toBe(1);

      // Restore owner1 as OWNER for subsequent tests
      const survivingOwnerToken =
        d1.status === 409 ? owner1.accessToken : owner2.accessToken;
      if (d1.status === 200) {
        await request(app.getHttpServer())
          .patch(`/api/v1/tenants/${tenantId}/members/${owner1Member.id}`)
          .set('Authorization', `Bearer ${survivingOwnerToken}`)
          .set('X-Tenant-Id', tenantId)
          .send({ role: 'OWNER' })
          .expect(200);
      }
    });

    it('AUD-004: enforces cafe & branch isolation on GET/PATCH /cafes and GET/POST /branches', async () => {
      // Cashier of Cafe 1 only sees Cafe 1 in GET /cafes
      const cashierCafes = await request(app.getHttpServer())
        .get('/api/v1/cafes')
        .set('Authorization', `Bearer ${cashierB1.accessToken}`)
        .set('X-Tenant-Id', tenantId)
        .expect(200);
      expect(cashierCafes.body.data.map((c: any) => c.id)).toEqual([cafe1Id]);

      // Cashier of Cafe 1 denied Cafe 2 details & branches (403)
      await request(app.getHttpServer())
        .get(`/api/v1/cafes/${cafe2Id}`)
        .set('Authorization', `Bearer ${cashierB1.accessToken}`)
        .set('X-Tenant-Id', tenantId)
        .expect(403);

      await request(app.getHttpServer())
        .get(`/api/v1/cafes/${cafe2Id}/branches`)
        .set('Authorization', `Bearer ${cashierB1.accessToken}`)
        .set('X-Tenant-Id', tenantId)
        .expect(403);

      // Branch-assigned MANAGER of Cafe 1 CANNOT PATCH Cafe 2 or Cafe 1 (403)
      await request(app.getHttpServer())
        .patch(`/api/v1/cafes/${cafe2Id}`)
        .set('Authorization', `Bearer ${mgrBranch1.accessToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ status: 'SUSPENDED' })
        .expect(403);

      // Branch-assigned MANAGER CANNOT create a branch in Cafe 2 (403)
      await request(app.getHttpServer())
        .post(`/api/v1/cafes/${cafe2Id}/branches`)
        .set('Authorization', `Bearer ${mgrBranch1.accessToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ name: 'Unauthorized Branch' })
        .expect(403);
    });

    it('AUD-005: GET /qr/branches/:branchId is strictly read-only and never re-issues a revoked QR', async () => {
      // Initial QR exists (created during authorized branch creation)
      const initial = await request(app.getHttpServer())
        .get(`/api/v1/qr/branches/${branch1Id}`)
        .set('Authorization', `Bearer ${cashierB1.accessToken}`)
        .set('X-Tenant-Id', tenantId)
        .expect(200);
      expect(initial.body.qrCode).toMatch(/^br_/);

      // OWNER revokes Branch 1 QR
      await request(app.getHttpServer())
        .post(`/api/v1/qr/branches/${branch1Id}/revoke`)
        .set('Authorization', `Bearer ${owner1.accessToken}`)
        .set('X-Tenant-Id', tenantId)
        .expect(200);

      // CASHIER calling GET must get 404 and MUST NOT create a new active QR in DB
      await request(app.getHttpServer())
        .get(`/api/v1/qr/branches/${branch1Id}`)
        .set('Authorization', `Bearer ${cashierB1.accessToken}`)
        .set('X-Tenant-Id', tenantId)
        .expect(404);

      const activeQrs = await prisma.qrToken.count({
        where: { branchId: branch1Id, tokenType: 'BRANCH_STATIC', isActive: true, revokedAt: null },
      });
      expect(activeQrs).toBe(0);

      // OWNER explicitly reissues -> now GET succeeds again
      const reissued = await request(app.getHttpServer())
        .post(`/api/v1/qr/branches/${branch1Id}/reissue`)
        .set('Authorization', `Bearer ${owner1.accessToken}`)
        .set('X-Tenant-Id', tenantId)
        .expect(200);
      expect(reissued.body.qrCode).not.toBe(initial.body.qrCode);

      const fetched = await request(app.getHttpServer())
        .get(`/api/v1/qr/branches/${branch1Id}`)
        .set('Authorization', `Bearer ${cashierB1.accessToken}`)
        .set('X-Tenant-Id', tenantId)
        .expect(200);
      expect(fetched.body.qrCode).toBe(reissued.body.qrCode);
    });

    it('AUD-006 & AUD-007: enforces Visits branch/cafe scope and blocks suspended-tenant staff on hybrid endpoints', async () => {
      // Customer joins Cafe 1 and Cafe 2
      const mem1 = (
        await request(app.getHttpServer())
          .post('/api/v1/memberships/join')
          .set('Authorization', `Bearer ${customer.accessToken}`)
          .send({ cafeId: cafe1Id, branchId: branch2Id })
          .expect(201)
      ).body;

      // Get Branch 2 QR and Customer QR
      const branch2Qr = (
        await request(app.getHttpServer())
          .get(`/api/v1/qr/branches/${branch2Id}`)
          .set('Authorization', `Bearer ${owner1.accessToken}`)
          .set('X-Tenant-Id', tenantId)
          .expect(200)
      ).body.qrCode;

      const customerQr = (
        await request(app.getHttpServer())
          .get('/api/v1/qr/me')
          .set('Authorization', `Bearer ${customer.accessToken}`)
          .expect(200)
      ).body.qrCode;

      // Customer starts a pending visit at Branch 2
      const visit = (
        await request(app.getHttpServer())
          .post('/api/v1/visits/start')
          .set('Authorization', `Bearer ${customer.accessToken}`)
          .send({ branchQrCode: branch2Qr })
          .expect(201)
      ).body;

      // Unassigned CASHIER cannot confirm visit at Branch 2 (403)
      await request(app.getHttpServer())
        .post('/api/v1/visits/confirm')
        .set('Authorization', `Bearer ${cashierNullBranch.accessToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ branchId: branch2Id, customerQrCode: customerQr })
        .expect(403);

      // Branch-1 MANAGER cannot confirm or cancel Branch-2 visit (403)
      await request(app.getHttpServer())
        .post('/api/v1/visits/confirm')
        .set('Authorization', `Bearer ${mgrBranch1.accessToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ branchId: branch2Id, customerQrCode: customerQr })
        .expect(403);

      await request(app.getHttpServer())
        .post(`/api/v1/visits/${visit.id}/cancel`)
        .set('Authorization', `Bearer ${mgrBranch1.accessToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ reason: 'Unauthorized cross-branch cancel' })
        .expect(403);

      // Branch-1 MANAGER & CASHIER cannot read Cafe 2 visits or Cafe 2 stats (403)
      await request(app.getHttpServer())
        .get(`/api/v1/visits/cafe/${cafe2Id}`)
        .set('Authorization', `Bearer ${cashierB1.accessToken}`)
        .set('X-Tenant-Id', tenantId)
        .expect(403);

      await request(app.getHttpServer())
        .get(`/api/v1/visits/stats/cafe/${cafe2Id}`)
        .set('Authorization', `Bearer ${mgrBranch1.accessToken}`)
        .set('X-Tenant-Id', tenantId)
        .expect(403);

      // Record a purchase at Branch 1 for AUD-007 hybrid endpoint test
      const purchase = (
        await request(app.getHttpServer())
          .post('/api/v1/purchases')
          .set('Authorization', `Bearer ${cashierB1.accessToken}`)
          .set('X-Tenant-Id', tenantId)
          .send({
            branchId: branch1Id,
            customerId: customer.userId,
            grossAmount: '50.00',
            idempotencyKey: `aud007-p-${ts}`,
          })
          .expect(201)
      ).body.purchase;

      // Suspend tenant in DB
      await prisma.tenant.update({
        where: { id: tenantId },
        data: { status: 'SUSPENDED' },
      });

      try {
        // Staff of suspended tenant MUST get 403 on all 3 hybrid endpoints
        await request(app.getHttpServer())
          .get(`/api/v1/memberships/${mem1.id}`)
          .set('Authorization', `Bearer ${owner1.accessToken}`)
          .set('X-Tenant-Id', tenantId)
          .expect(403);

        await request(app.getHttpServer())
          .get(`/api/v1/purchases/${purchase.id}`)
          .set('Authorization', `Bearer ${owner1.accessToken}`)
          .set('X-Tenant-Id', tenantId)
          .expect(403);

        await request(app.getHttpServer())
          .post(`/api/v1/visits/${visit.id}/cancel`)
          .set('Authorization', `Bearer ${owner1.accessToken}`)
          .set('X-Tenant-Id', tenantId)
          .send({ reason: 'Suspended tenant attempt' })
          .expect(403);

        // Customer retains historical read access on own membership/purchase/loyalty status
        await request(app.getHttpServer())
          .get(`/api/v1/memberships/${mem1.id}`)
          .set('Authorization', `Bearer ${customer.accessToken}`)
          .expect(200);

        await request(app.getHttpServer())
          .get(`/api/v1/purchases/${purchase.id}`)
          .set('Authorization', `Bearer ${customer.accessToken}`)
          .expect(200);

        // Available rewards for suspended tenant cafe returns 403
        await request(app.getHttpServer())
          .get(`/api/v1/rewards/available/cafe/${cafe1Id}`)
          .set('Authorization', `Bearer ${customer.accessToken}`)
          .expect(403);
      } finally {
        await prisma.tenant.update({
          where: { id: tenantId },
          data: { status: 'ACTIVE' },
        });
      }
    });
  });

  // ==========================================================================
  // AUD-008, AUD-009, AUD-010: Loyalty Accounting Invariants & Reward TOCTOU
  // ==========================================================================
  describe('AUD-008, AUD-009 & AUD-010: Loyalty Bucket Accounting & Reward Redemption TOCTOU', () => {
    let owner: { accessToken: string; userId: string };
    let tenantId: string;
    let cafeId: string;
    let branchId: string;
    let programId: string;
    let reward100Id: string;
    let reward60Id: string;

    async function assertLedgerInvariant(customerId: string) {
      const account = await prisma.loyaltyAccount.findUniqueOrThrow({
        where: { cafeId_customerId: { cafeId, customerId } },
      });
      const buckets = await prisma.loyaltyPointBucket.findMany({
        where: { loyaltyAccountId: account.id },
      });
      const now = new Date();
      const unexpiredBucketSum = buckets
        .filter((b) => b.remainingPoints > 0 && (!b.expiresAt || b.expiresAt > now))
        .reduce((sum, b) => sum + b.remainingPoints, 0);

      const txAgg = await prisma.loyaltyTransaction.aggregate({
        where: { loyaltyAccountId: account.id },
        _sum: { points: true },
      });

      expect(unexpiredBucketSum).toBe(Math.max(0, account.pointsBalance));
      expect(txAgg._sum.points ?? 0).toBe(account.pointsBalance);
      return { account, buckets, unexpiredBucketSum };
    }

    beforeAll(async () => {
      owner = await registerUser('Loyalty Owner', `aud-loy-o-${ts}@test.app`);
      tenantId = (
        await request(app.getHttpServer())
          .post('/api/v1/tenants')
          .set('Authorization', `Bearer ${owner.accessToken}`)
          .send({ name: `AUD Loyalty ${ts}`, slug: `aud-loy-${ts}`, planCode: 'pro' })
          .expect(201)
      ).body.id;

      cafeId = (
        await request(app.getHttpServer())
          .post('/api/v1/cafes')
          .set('Authorization', `Bearer ${owner.accessToken}`)
          .set('X-Tenant-Id', tenantId)
          .send({ name: 'AUD Loyalty Cafe' })
          .expect(201)
      ).body.id;

      branchId = (
        await request(app.getHttpServer())
          .post(`/api/v1/cafes/${cafeId}/branches`)
          .set('Authorization', `Bearer ${owner.accessToken}`)
          .set('X-Tenant-Id', tenantId)
          .send({ name: 'AUD Loyalty Branch' })
          .expect(201)
      ).body.id;

      // 1 EGP = 1 point, expires in 30 days
      programId = (
        await request(app.getHttpServer())
          .post('/api/v1/loyalty/programs')
          .set('Authorization', `Bearer ${owner.accessToken}`)
          .set('X-Tenant-Id', tenantId)
          .send({
            cafeId,
            name: 'Points Program',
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
          .send({
            cafeId,
            loyaltyProgramId: programId,
            name: '100 Pt Reward',
            pointsRequired: 100,
          })
          .expect(201)
      ).body.id;

      reward60Id = (
        await request(app.getHttpServer())
          .post('/api/v1/rewards')
          .set('Authorization', `Bearer ${owner.accessToken}`)
          .set('X-Tenant-Id', tenantId)
          .send({
            cafeId,
            loyaltyProgramId: programId,
            name: '60 Pt Reward',
            pointsRequired: 60,
          })
          .expect(201)
      ).body.id;
    }, 30000);

    it('AUD-008: P1 (+100), P2 (+100), redeem 100 from P1, refund P1, earn P3 (+50), expire P2 preserves P3 points', async () => {
      const cust = await registerUser('Cust AUD008', `aud008-c1-${ts}@test.app`);
      await request(app.getHttpServer())
        .post('/api/v1/memberships/join')
        .set('Authorization', `Bearer ${cust.accessToken}`)
        .send({ cafeId, branchId })
        .expect(201);

      // P1 earns 100
      const p1 = (
        await request(app.getHttpServer())
          .post('/api/v1/purchases')
          .set('Authorization', `Bearer ${owner.accessToken}`)
          .set('X-Tenant-Id', tenantId)
          .send({ branchId, customerId: cust.userId, grossAmount: '100.00', idempotencyKey: `aud008-p1-${ts}` })
          .expect(201)
      ).body.purchase;

      // P2 earns 100
      const p2 = (
        await request(app.getHttpServer())
          .post('/api/v1/purchases')
          .set('Authorization', `Bearer ${owner.accessToken}`)
          .set('X-Tenant-Id', tenantId)
          .send({ branchId, customerId: cust.userId, grossAmount: '100.00', idempotencyKey: `aud008-p2-${ts}` })
          .expect(201)
      ).body.purchase;

      // Redeem 100 (FIFO consumes P1's bucket first)
      await request(app.getHttpServer())
        .post('/api/v1/rewards/redeem')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ branchId, rewardId: reward100Id, customerId: cust.userId, idempotencyKey: `aud008-r1-${ts}` })
        .expect(201);

      let state = await assertLedgerInvariant(cust.userId);
      expect(state.account.pointsBalance).toBe(100);

      // Refund P1 (whose bucket was already consumed)
      await request(app.getHttpServer())
        .post(`/api/v1/purchases/${p1.id}/refund`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ reason: 'Refund P1 after spend', idempotencyKey: `aud008-ref1-${ts}` })
        .expect(200);

      state = await assertLedgerInvariant(cust.userId);
      expect(state.account.pointsBalance).toBe(0);
      expect(state.unexpiredBucketSum).toBe(0);

      // Idempotent replay of same refund returns 200 without double deduction
      await request(app.getHttpServer())
        .post(`/api/v1/purchases/${p1.id}/refund`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ reason: 'Refund P1 after spend', idempotencyKey: `aud008-ref1-${ts}` })
        .expect(200);

      // Reusing the same refund idempotency key on P2 returns 409 (not 500)
      await request(app.getHttpServer())
        .post(`/api/v1/purchases/${p2.id}/refund`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ reason: 'Wrong key reuse', idempotencyKey: `aud008-ref1-${ts}` })
        .expect(409);

      // Earn P3 (+50)
      await request(app.getHttpServer())
        .post('/api/v1/purchases')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ branchId, customerId: cust.userId, grossAmount: '50.00', idempotencyKey: `aud008-p3-${ts}` })
        .expect(201);

      // Backdate P2's bucket expiresAt to the past so P2 expires
      await prisma.loyaltyPointBucket.updateMany({
        where: { purchaseId: p2.id },
        data: { expiresAt: new Date(Date.now() - 60_000) },
      });

      // Trigger settlement via loyalty status & a new tiny earn or read
      const statusRes = await request(app.getHttpServer())
        .get(`/api/v1/loyalty/status/cafe/${cafeId}`)
        .set('Authorization', `Bearer ${cust.accessToken}`)
        .expect(200);

      // P3's 50 unexpired points MUST be completely preserved!
      expect(statusRes.body.pointsWallet.currentBalance).toBe(50);
      state = await assertLedgerInvariant(cust.userId);
      expect(state.account.pointsBalance).toBe(50);
    });

    it('AUD-009: Earn 100, expire 100, refund original purchase does NOT double-deduct into negative balance', async () => {
      const cust = await registerUser('Cust AUD009', `aud009-c1-${ts}@test.app`);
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
          .send({ branchId, customerId: cust.userId, grossAmount: '100.00', idempotencyKey: `aud009-p1-${ts}` })
          .expect(201)
      ).body.purchase;

      // Force P1 bucket expiry into the past
      await prisma.loyaltyPointBucket.updateMany({
        where: { purchaseId: p1.id },
        data: { expiresAt: new Date(Date.now() - 60_000) },
      });

      // Refund P1 -> settleExpiredBuckets expires 100 (balance 100->0), then refund sees alreadyExpiredPoints=100 -> reversiblePoints=0!
      await request(app.getHttpServer())
        .post(`/api/v1/purchases/${p1.id}/refund`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ reason: 'Refund after expiration', idempotencyKey: `aud009-ref1-${ts}` })
        .expect(200);

      const state = await assertLedgerInvariant(cust.userId);
      expect(state.account.pointsBalance).toBe(0);

      const refundTx = await prisma.loyaltyTransaction.findFirstOrThrow({
        where: { purchaseId: p1.id, transactionType: 'REFUND' },
      });
      expect(refundTx.points).toBe(0);
      expect((refundTx.metadata as any).alreadyExpiredPoints).toBe(100);
    });

    it('AUD-008: Partial redemption (60 of 100) followed by refund produces -60 deficit recovered cleanly on next earn', async () => {
      const cust = await registerUser('Cust Partial', `aud008-part-${ts}@test.app`);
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
          .send({ branchId, customerId: cust.userId, grossAmount: '100.00', idempotencyKey: `aud008-part-p1-${ts}` })
          .expect(201)
      ).body.purchase;

      await request(app.getHttpServer())
        .post('/api/v1/rewards/redeem')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ branchId, rewardId: reward60Id, customerId: cust.userId, idempotencyKey: `aud008-part-r1-${ts}` })
        .expect(201);

      await request(app.getHttpServer())
        .post(`/api/v1/purchases/${p1.id}/refund`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ reason: 'Partial spend refund', idempotencyKey: `aud008-part-ref1-${ts}` })
        .expect(200);

      let state = await assertLedgerInvariant(cust.userId);
      expect(state.account.pointsBalance).toBe(-60);
      expect(state.unexpiredBucketSum).toBe(0);

      // Next earn of 100 absorbs 60 deficit -> balance 40, bucket remaining 40
      await request(app.getHttpServer())
        .post('/api/v1/purchases')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ branchId, customerId: cust.userId, grossAmount: '100.00', idempotencyKey: `aud008-part-p2-${ts}` })
        .expect(201);

      state = await assertLedgerInvariant(cust.userId);
      expect(state.account.pointsBalance).toBe(40);
      expect(state.unexpiredBucketSum).toBe(40);
    });

    it('AUD-010: serializes concurrent reward deactivation and price change against redemption', async () => {
      const cust = await registerUser('Cust TOCTOU', `aud010-c1-${ts}@test.app`);
      await request(app.getHttpServer())
        .post('/api/v1/memberships/join')
        .set('Authorization', `Bearer ${cust.accessToken}`)
        .send({ cafeId, branchId })
        .expect(201);

      // Give customer 300 points
      await request(app.getHttpServer())
        .post('/api/v1/purchases')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ branchId, customerId: cust.userId, grossAmount: '300.00', idempotencyKey: `aud010-p1-${ts}` })
        .expect(201);

      // 1. Concurrent deactivation vs redemption
      const deactivateRewardId = (
        await request(app.getHttpServer())
          .post('/api/v1/rewards')
          .set('Authorization', `Bearer ${owner.accessToken}`)
          .set('X-Tenant-Id', tenantId)
          .send({ cafeId, loyaltyProgramId: programId, name: 'Flash Reward', pointsRequired: 50 })
          .expect(201)
      ).body.id;

      const [redeemRes, deactRes] = await Promise.all([
        request(app.getHttpServer())
          .post('/api/v1/rewards/redeem')
          .set('Authorization', `Bearer ${owner.accessToken}`)
          .set('X-Tenant-Id', tenantId)
          .send({ branchId, rewardId: deactivateRewardId, customerId: cust.userId, idempotencyKey: `aud010-red1-${ts}` }),
        request(app.getHttpServer())
          .patch(`/api/v1/rewards/${deactivateRewardId}`)
          .set('Authorization', `Bearer ${owner.accessToken}`)
          .set('X-Tenant-Id', tenantId)
          .send({ status: 'INACTIVE' }),
      ]);

      expect(deactRes.status).toBe(200);
      expect([201, 400]).toContain(redeemRes.status);

      // Once deactivated, any subsequent redemption MUST fail with 400
      await request(app.getHttpServer())
        .post('/api/v1/rewards/redeem')
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ branchId, rewardId: deactivateRewardId, customerId: cust.userId, idempotencyKey: `aud010-red2-${ts}` })
        .expect(400);

      // 2. Concurrent price change (50 -> 200) vs redemption
      const priceRewardId = (
        await request(app.getHttpServer())
          .post('/api/v1/rewards')
          .set('Authorization', `Bearer ${owner.accessToken}`)
          .set('X-Tenant-Id', tenantId)
          .send({ cafeId, loyaltyProgramId: programId, name: 'Repriced Reward', pointsRequired: 50 })
          .expect(201)
      ).body.id;

      const [redeemPriceRes, updatePriceRes] = await Promise.all([
        request(app.getHttpServer())
          .post('/api/v1/rewards/redeem')
          .set('Authorization', `Bearer ${owner.accessToken}`)
          .set('X-Tenant-Id', tenantId)
          .send({ branchId, rewardId: priceRewardId, customerId: cust.userId, idempotencyKey: `aud010-price1-${ts}` }),
        request(app.getHttpServer())
          .patch(`/api/v1/rewards/${priceRewardId}`)
          .set('Authorization', `Bearer ${owner.accessToken}`)
          .set('X-Tenant-Id', tenantId)
          .send({ pointsRequired: 200 }),
      ]);

      expect(updatePriceRes.status).toBe(200);
      expect(redeemPriceRes.status).toBe(201);
      expect([50, 200]).toContain(redeemPriceRes.body.pointsSpent);

      // Verify ledger invariant holds strictly after all concurrent operations
      await assertLedgerInvariant(cust.userId);
    });
  });

  // ==========================================================================
  // AUD-012: Authentication Brute-Force Rate Limiting (429)
  // ==========================================================================
  describe('AUD-012: Auth login rate limiting returns 429', () => {
    it('throttles repeated POST /auth/login attempts with 429 Too Many Requests', async () => {
      // THROTTLE_AUTH_LOGIN_LIMIT was configured to 5 for this suite
      const statuses: number[] = [];
      for (let i = 0; i < 7; i++) {
        const res = await request(app.getHttpServer())
          .post('/api/v1/auth/login')
          .send({
            identifier: `nonexistent-${i}-${ts}@test.app`,
            password: 'WrongPassword123!',
          });
        statuses.push(res.status);
      }

      expect(statuses.slice(0, 5).every((s) => s === 401)).toBe(true);
      expect(statuses[5]).toBe(429);
      expect(statuses[6]).toBe(429);
    });
  });
});

