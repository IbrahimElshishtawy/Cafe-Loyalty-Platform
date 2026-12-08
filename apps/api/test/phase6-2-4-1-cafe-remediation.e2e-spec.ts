import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { CafeStatus, PlatformRole, TenantRole } from '@prisma/client';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/database/prisma.service';

describe('Phase 6.2.4.1 — Cafe Status Authorization & Decimal(10,2) Remediation E2E', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const ts = Date.now();
  const ownerEmail = `p6241-owner-${ts}@test.app`;
  const tenantMgrEmail = `p6241-tmgr-${ts}@test.app`;
  const branchMgrEmail = `p6241-bmgr-${ts}@test.app`;
  const cashierEmail = `p6241-cashier-${ts}@test.app`;
  const superAdminEmail = `p6241-admin-${ts}@test.app`;
  const outsiderEmail = `p6241-user-${ts}@test.app`;

  let ownerToken: string;
  let tenantMgrToken: string;
  let branchMgrToken: string;
  let cashierToken: string;
  let superAdminToken: string;
  let outsiderToken: string;

  let tenantId: string;
  let cafeId: string;
  let branchId: string;

  async function registerAndLogin(email: string, fullName: string) {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ fullName, email, password: 'Password123!' })
      .expect(201);
    return {
      userId: res.body.user.id as string,
      accessToken: res.body.accessToken as string,
    };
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

    const owner = await registerAndLogin(ownerEmail, 'Owner 6241');
    ownerToken = owner.accessToken;

    const tenantRes = await request(app.getHttpServer())
      .post('/api/v1/tenants')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: `Tenant 6241 ${ts}`, slug: `tenant-6241-${ts}` })
      .expect(201);
    tenantId = tenantRes.body.id;

    const cafeRes = await request(app.getHttpServer())
      .post('/api/v1/cafes')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('X-Tenant-Id', tenantId)
      .send({ name: 'Baseline Cafe', description: 'Initial desc' })
      .expect(201);
    cafeId = cafeRes.body.id;

    const branchRes = await request(app.getHttpServer())
      .post(`/api/v1/cafes/${cafeId}/branches`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('X-Tenant-Id', tenantId)
      .send({ name: 'Main Branch' })
      .expect(201);
    branchId = branchRes.body.id;

    const tenantMgr = await registerAndLogin(tenantMgrEmail, 'Tenant Mgr 6241');
    tenantMgrToken = tenantMgr.accessToken;
    await prisma.tenantMember.create({
      data: {
        tenantId,
        userId: tenantMgr.userId,
        role: TenantRole.MANAGER,
        branchId: null,
      },
    });

    const branchMgr = await registerAndLogin(branchMgrEmail, 'Branch Mgr 6241');
    branchMgrToken = branchMgr.accessToken;
    await prisma.tenantMember.create({
      data: {
        tenantId,
        userId: branchMgr.userId,
        role: TenantRole.MANAGER,
        branchId,
      },
    });

    const cashier = await registerAndLogin(cashierEmail, 'Cashier 6241');
    cashierToken = cashier.accessToken;
    await prisma.tenantMember.create({
      data: {
        tenantId,
        userId: cashier.userId,
        role: TenantRole.CASHIER,
        branchId,
      },
    });

    const superAdmin = await registerAndLogin(superAdminEmail, 'Super Admin 6241');
    await prisma.user.update({
      where: { id: superAdmin.userId },
      data: { platformRole: PlatformRole.SUPER_ADMIN },
    });
    const adminLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: superAdminEmail, password: 'Password123!' })
      .expect(200);
    superAdminToken = adminLogin.body.accessToken;

    const outsider = await registerAndLogin(outsiderEmail, 'Outsider User 6241');
    outsiderToken = outsider.accessToken;
  });

  afterAll(async () => {
    if (tenantId) {
      await prisma.tenant.deleteMany({ where: { id: tenantId } });
    }
    await prisma.user.deleteMany({
      where: {
        email: {
          in: [
            ownerEmail,
            tenantMgrEmail,
            branchMgrEmail,
            cashierEmail,
            superAdminEmail,
            outsiderEmail,
          ],
        },
      },
    });
    await app.close();
  });

  describe('AUD-6.2.4-H1 — PATCH /api/v1/cafes/:cafeId status authorization', () => {
    it('1. Tenant-wide MANAGER + { status: "INACTIVE" } -> 403 and DB unchanged', async () => {
      await request(app.getHttpServer())
        .patch(`/api/v1/cafes/${cafeId}`)
        .set('Authorization', `Bearer ${tenantMgrToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ status: CafeStatus.INACTIVE })
        .expect(403);

      const dbCafe = await prisma.cafe.findUniqueOrThrow({ where: { id: cafeId } });
      expect(dbCafe.status).toBe(CafeStatus.ACTIVE);
    });

    it('2. Tenant-wide MANAGER + { status: "SUSPENDED" } -> 403 and DB unchanged', async () => {
      await request(app.getHttpServer())
        .patch(`/api/v1/cafes/${cafeId}`)
        .set('Authorization', `Bearer ${tenantMgrToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ status: CafeStatus.SUSPENDED })
        .expect(403);

      const dbCafe = await prisma.cafe.findUniqueOrThrow({ where: { id: cafeId } });
      expect(dbCafe.status).toBe(CafeStatus.ACTIVE);
    });

    it('3. Tenant-wide MANAGER + { status: "ACTIVE" } -> 403 and DB unchanged', async () => {
      // Even when sending status equal to current status, or combined with metadata, must be 403
      await request(app.getHttpServer())
        .patch(`/api/v1/cafes/${cafeId}`)
        .set('Authorization', `Bearer ${tenantMgrToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ name: 'Should Not Persist', status: CafeStatus.ACTIVE })
        .expect(403);

      const dbCafe = await prisma.cafe.findUniqueOrThrow({ where: { id: cafeId } });
      expect(dbCafe.name).toBe('Baseline Cafe');
      expect(dbCafe.status).toBe(CafeStatus.ACTIVE);
    });

    it('4. Tenant-wide MANAGER + { name: "Updated Cafe" } -> 200 and DB updated', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/api/v1/cafes/${cafeId}`)
        .set('Authorization', `Bearer ${tenantMgrToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ name: 'Updated Cafe', description: 'Manager updated desc' })
        .expect(200);

      expect(res.body.name).toBe('Updated Cafe');
      const dbCafe = await prisma.cafe.findUniqueOrThrow({ where: { id: cafeId } });
      expect(dbCafe.name).toBe('Updated Cafe');
      expect(dbCafe.description).toBe('Manager updated desc');
      expect(dbCafe.status).toBe(CafeStatus.ACTIVE);
    });

    it('5. OWNER + each supported status (INACTIVE, SUSPENDED, ACTIVE) -> 200 and DB updated', async () => {
      for (const nextStatus of [
        CafeStatus.INACTIVE,
        CafeStatus.SUSPENDED,
        CafeStatus.ACTIVE,
      ]) {
        const res = await request(app.getHttpServer())
          .patch(`/api/v1/cafes/${cafeId}`)
          .set('Authorization', `Bearer ${ownerToken}`)
          .set('X-Tenant-Id', tenantId)
          .send({ status: nextStatus })
          .expect(200);

        expect(res.body.status).toBe(nextStatus);
        const dbCafe = await prisma.cafe.findUniqueOrThrow({ where: { id: cafeId } });
        expect(dbCafe.status).toBe(nextStatus);
      }
    });

    it('6 & 7. Branch-locked MANAGER + metadata or status update -> 403 and DB unchanged', async () => {
      await request(app.getHttpServer())
        .patch(`/api/v1/cafes/${cafeId}`)
        .set('Authorization', `Bearer ${branchMgrToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ name: 'Branch Mgr Hack' })
        .expect(403);

      await request(app.getHttpServer())
        .patch(`/api/v1/cafes/${cafeId}`)
        .set('Authorization', `Bearer ${branchMgrToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ status: CafeStatus.SUSPENDED })
        .expect(403);

      const dbCafe = await prisma.cafe.findUniqueOrThrow({ where: { id: cafeId } });
      expect(dbCafe.name).toBe('Updated Cafe');
      expect(dbCafe.status).toBe(CafeStatus.ACTIVE);
    });

    it('8. CASHIER and non-member USER + PATCH -> 403 and DB unchanged', async () => {
      await request(app.getHttpServer())
        .patch(`/api/v1/cafes/${cafeId}`)
        .set('Authorization', `Bearer ${cashierToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ name: 'Cashier Hack' })
        .expect(403);

      await request(app.getHttpServer())
        .patch(`/api/v1/cafes/${cafeId}`)
        .set('Authorization', `Bearer ${outsiderToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ name: 'Outsider Hack' })
        .expect(403);

      const dbCafe = await prisma.cafe.findUniqueOrThrow({ where: { id: cafeId } });
      expect(dbCafe.name).toBe('Updated Cafe');
    });

    it('9. SUPER_ADMIN requires valid X-Tenant-Id and can update status with valid tenant context', async () => {
      // Missing X-Tenant-Id -> 400
      await request(app.getHttpServer())
        .patch(`/api/v1/cafes/${cafeId}`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ status: CafeStatus.SUSPENDED })
        .expect(400);

      // Valid X-Tenant-Id -> 200
      await request(app.getHttpServer())
        .patch(`/api/v1/cafes/${cafeId}`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ status: CafeStatus.SUSPENDED })
        .expect(200);

      let dbCafe = await prisma.cafe.findUniqueOrThrow({ where: { id: cafeId } });
      expect(dbCafe.status).toBe(CafeStatus.SUSPENDED);

      // Restore ACTIVE
      await request(app.getHttpServer())
        .patch(`/api/v1/cafes/${cafeId}`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .set('X-Tenant-Id', tenantId)
        .send({ status: CafeStatus.ACTIVE })
        .expect(200);

      dbCafe = await prisma.cafe.findUniqueOrThrow({ where: { id: cafeId } });
      expect(dbCafe.status).toBe(CafeStatus.ACTIVE);
    });
  });

  describe('AUD-6.2.4-M2 — POST /api/v1/cafes Decimal(10, 2) validation & exact persistence', () => {
    it.each([
      { input: '1', expected: '1' },
      { input: '1.00', expected: '1' },
      { input: '99999999.99', expected: '99999999.99' },
    ])(
      'accepts valid amountPerPoint=$input and persists exact Decimal(10, 2)',
      async ({ input, expected }) => {
        const res = await request(app.getHttpServer())
          .post('/api/v1/cafes')
          .set('Authorization', `Bearer ${ownerToken}`)
          .set('X-Tenant-Id', tenantId)
          .send({
            name: `Decimal Cafe ${input}`,
            amountPerPoint: input,
            minRedeemPoints: 25,
            currency: 'EGP',
          })
          .expect(201);

        expect(res.body.loyaltyRule.amountPerPoint).toBe(expected);
        const dbRule = await prisma.loyaltyRule.findUniqueOrThrow({
          where: { cafeId: res.body.id },
        });
        expect(dbRule.amountPerPoint.toString()).toBe(expected);
      },
    );

    it.each([
      '100000000',
      '99999999.999',
      '99999999999999999.99',
      '0',
      '-1',
      '-10.50',
      'not-a-number',
      '10.',
      '.50',
    ])(
      'rejects invalid amountPerPoint=%s with 400 Bad Request (never 500)',
      async (invalidAmount) => {
        const res = await request(app.getHttpServer())
          .post('/api/v1/cafes')
          .set('Authorization', `Bearer ${ownerToken}`)
          .set('X-Tenant-Id', tenantId)
          .send({
            name: 'Invalid Decimal Cafe',
            amountPerPoint: invalidAmount,
          })
          .expect(400);

        expect(JSON.stringify(res.body.message)).toContain('amountPerPoint');
      },
    );
  });
});
