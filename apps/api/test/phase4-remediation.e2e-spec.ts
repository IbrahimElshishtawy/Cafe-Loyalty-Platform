import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/database/prisma.service';

describe('Phase 4.2 Remediation — SEC-01 (QR Branch Auth) & SEC-02 (Membership Read Auth)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const ts = Date.now();
  const pass = 'SecAudit123!';

  const ownerAEmail = `p4r-ownerA-${ts}@test.app`;
  const ownerBEmail = `p4r-ownerB-${ts}@test.app`;
  const mgrTenantWideEmail = `p4r-mgr-all-${ts}@test.app`;
  const mgrBranch1Email = `p4r-mgr-b1-${ts}@test.app`;
  const cashierB1Email = `p4r-cash-b1-${ts}@test.app`;
  const cashierNullBranchEmail = `p4r-cash-null-${ts}@test.app`;
  const customer1Email = `p4r-cust1-${ts}@test.app`;
  const customer2Email = `p4r-cust2-${ts}@test.app`;

  let ownerAToken: string;
  let ownerBToken: string;
  let mgrTenantWideToken: string;
  let mgrBranch1Token: string;
  let cashierB1Token: string;
  let cashierNullBranchToken: string;
  let customer1Token: string;
  let customer2Token: string;

  let tenantAId: string;
  let tenantBId: string;
  let cafeA1Id: string;
  let cafeA2Id: string;
  let cafeB1Id: string;
  let branchA1_1Id: string;
  let branchA1_2Id: string;
  let branchA2_1Id: string;
  let branchB1_1Id: string;
  let membershipA1Id: string;
  let membershipA2Id: string;

  async function registerUser(fullName: string, email: string, phone?: string) {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ fullName, email, phone, password: pass })
      .expect(201);
    return res.body.accessToken as string;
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

    // Register users
    ownerAToken = await registerUser('Owner A', ownerAEmail);
    ownerBToken = await registerUser('Owner B', ownerBEmail);
    mgrTenantWideToken = await registerUser('Mgr Tenant Wide', mgrTenantWideEmail);
    mgrBranch1Token = await registerUser('Mgr Branch 1', mgrBranch1Email);
    cashierB1Token = await registerUser('Cashier B1', cashierB1Email);
    cashierNullBranchToken = await registerUser('Cashier Null Branch', cashierNullBranchEmail);
    customer1Token = await registerUser('Customer One', customer1Email, `+2015${String(ts).slice(-7)}1`);
    customer2Token = await registerUser('Customer Two', customer2Email, `+2015${String(ts).slice(-7)}2`);

    // Create Tenant A and Tenant B
    const tA = await request(app.getHttpServer())
      .post('/api/v1/tenants')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ name: `P4R Tenant A ${ts}`, slug: `p4r-tenant-a-${ts}`, planCode: 'pro' })
      .expect(201);
    tenantAId = tA.body.id;

    const tB = await request(app.getHttpServer())
      .post('/api/v1/tenants')
      .set('Authorization', `Bearer ${ownerBToken}`)
      .send({ name: `P4R Tenant B ${ts}`, slug: `p4r-tenant-b-${ts}`, planCode: 'pro' })
      .expect(201);
    tenantBId = tB.body.id;

    // Create Cafes
    const cA1 = await request(app.getHttpServer())
      .post('/api/v1/cafes')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('X-Tenant-Id', tenantAId)
      .send({ name: 'Cafe A1' })
      .expect(201);
    cafeA1Id = cA1.body.id;

    const cA2 = await request(app.getHttpServer())
      .post('/api/v1/cafes')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('X-Tenant-Id', tenantAId)
      .send({ name: 'Cafe A2' })
      .expect(201);
    cafeA2Id = cA2.body.id;

    const cB1 = await request(app.getHttpServer())
      .post('/api/v1/cafes')
      .set('Authorization', `Bearer ${ownerBToken}`)
      .set('X-Tenant-Id', tenantBId)
      .send({ name: 'Cafe B1' })
      .expect(201);
    cafeB1Id = cB1.body.id;

    // Create Branches
    const bA1_1 = await request(app.getHttpServer())
      .post(`/api/v1/cafes/${cafeA1Id}/branches`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('X-Tenant-Id', tenantAId)
      .send({ name: 'Branch A1-1' })
      .expect(201);
    branchA1_1Id = bA1_1.body.id;

    const bA1_2 = await request(app.getHttpServer())
      .post(`/api/v1/cafes/${cafeA1Id}/branches`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('X-Tenant-Id', tenantAId)
      .send({ name: 'Branch A1-2' })
      .expect(201);
    branchA1_2Id = bA1_2.body.id;

    const bA2_1 = await request(app.getHttpServer())
      .post(`/api/v1/cafes/${cafeA2Id}/branches`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('X-Tenant-Id', tenantAId)
      .send({ name: 'Branch A2-1' })
      .expect(201);
    branchA2_1Id = bA2_1.body.id;

    const bB1_1 = await request(app.getHttpServer())
      .post(`/api/v1/cafes/${cafeB1Id}/branches`)
      .set('Authorization', `Bearer ${ownerBToken}`)
      .set('X-Tenant-Id', tenantBId)
      .send({ name: 'Branch B1-1' })
      .expect(201);
    branchB1_1Id = bB1_1.body.id;

    // Assign Staff in Tenant A
    await request(app.getHttpServer())
      .post(`/api/v1/tenants/${tenantAId}/members`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('X-Tenant-Id', tenantAId)
      .send({ identifier: mgrTenantWideEmail, role: 'MANAGER' })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/tenants/${tenantAId}/members`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('X-Tenant-Id', tenantAId)
      .send({ identifier: mgrBranch1Email, role: 'MANAGER', branchId: branchA1_1Id })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/tenants/${tenantAId}/members`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('X-Tenant-Id', tenantAId)
      .send({ identifier: cashierB1Email, role: 'CASHIER', branchId: branchA1_1Id })
      .expect(201);

    // AUD-002: API now rejects creating a CASHIER without branchId (400); seed legacy DB row to keep defense-in-depth 403 assertions active
    await request(app.getHttpServer())
      .post(`/api/v1/tenants/${tenantAId}/members`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('X-Tenant-Id', tenantAId)
      .send({ identifier: cashierNullBranchEmail, role: 'CASHIER' })
      .expect(400);

    const cashierNullBranchUser = await prisma.user.findUniqueOrThrow({
      where: { email: cashierNullBranchEmail.toLowerCase() },
      select: { id: true },
    });
    await prisma.tenantMember.create({
      data: {
        tenantId: tenantAId,
        userId: cashierNullBranchUser.id,
        role: 'CASHIER',
        branchId: null,
      },
    });

    // Join Customer 1 to Cafe A1 and Customer 2 to Cafe A2
    const m1 = await request(app.getHttpServer())
      .post('/api/v1/memberships/join')
      .set('Authorization', `Bearer ${customer1Token}`)
      .send({ cafeId: cafeA1Id, branchId: branchA1_1Id })
      .expect(201);
    membershipA1Id = m1.body.id;

    const m2 = await request(app.getHttpServer())
      .post('/api/v1/memberships/join')
      .set('Authorization', `Bearer ${customer2Token}`)
      .send({ cafeId: cafeA2Id, branchId: branchA2_1Id })
      .expect(201);
    membershipA2Id = m2.body.id;
  }, 30000);

  afterAll(async () => {
    await prisma.$disconnect();
    await app.close();
  });

  describe('SEC-01: GET /qr/branches/:branchId authorization', () => {
    it('allows CASHIER to access their assigned branch QR', async () => {
      const res = await request(app.getHttpServer())
        .get(`/api/v1/qr/branches/${branchA1_1Id}`)
        .set('Authorization', `Bearer ${cashierB1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(200);
      expect(res.body.qrCode).toMatch(/^br_/);
      expect(res.body.branchId).toBe(branchA1_1Id);
    });

    it('denies CASHIER access to unassigned branch in the same cafe (403)', async () => {
      await request(app.getHttpServer())
        .get(`/api/v1/qr/branches/${branchA1_2Id}`)
        .set('Authorization', `Bearer ${cashierB1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(403);
    });

    it('denies CASHIER access to same-tenant cross-cafe branch (403)', async () => {
      await request(app.getHttpServer())
        .get(`/api/v1/qr/branches/${branchA2_1Id}`)
        .set('Authorization', `Bearer ${cashierB1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(403);
    });

    it('denies CASHIER with null branch assignment (403)', async () => {
      await request(app.getHttpServer())
        .get(`/api/v1/qr/branches/${branchA1_1Id}`)
        .set('Authorization', `Bearer ${cashierNullBranchToken}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(403);
    });

    it('enforces branch scope for branch-assigned MANAGER and allows tenant-wide MANAGER', async () => {
      await request(app.getHttpServer())
        .get(`/api/v1/qr/branches/${branchA1_1Id}`)
        .set('Authorization', `Bearer ${mgrBranch1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(200);

      await request(app.getHttpServer())
        .get(`/api/v1/qr/branches/${branchA1_2Id}`)
        .set('Authorization', `Bearer ${mgrBranch1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(403);

      await request(app.getHttpServer())
        .get(`/api/v1/qr/branches/${branchA2_1Id}`)
        .set('Authorization', `Bearer ${mgrTenantWideToken}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(200);
    });

    it('denies cross-tenant branch QR access (404 with own tenant, 403 with spoofed tenant)', async () => {
      await request(app.getHttpServer())
        .get(`/api/v1/qr/branches/${branchB1_1Id}`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(404);

      await request(app.getHttpServer())
        .get(`/api/v1/qr/branches/${branchA1_1Id}`)
        .set('Authorization', `Bearer ${ownerBToken}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(403);
    });
  });

  describe('SEC-02: GET /memberships/cafe/:cafeId & membership read authorization', () => {
    it('allows CASHIER to read memberships of their authorized cafe with minimized customer PII', async () => {
      const res = await request(app.getHttpServer())
        .get(`/api/v1/memberships/cafe/${cafeA1Id}`)
        .set('Authorization', `Bearer ${cashierB1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(200);

      expect(res.body.data.length).toBeGreaterThanOrEqual(1);
      expect(res.body.data[0].customer.fullName).toBe('Customer One');
      expect(res.body.data[0].customer.email).toBeNull();
    });

    it('denies CASHIER access to same-tenant cross-cafe memberships (403)', async () => {
      await request(app.getHttpServer())
        .get(`/api/v1/memberships/cafe/${cafeA2Id}`)
        .set('Authorization', `Bearer ${cashierB1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(403);
    });

    it('denies CASHIER with null branch assignment from reading memberships (403)', async () => {
      await request(app.getHttpServer())
        .get(`/api/v1/memberships/cafe/${cafeA1Id}`)
        .set('Authorization', `Bearer ${cashierNullBranchToken}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(403);

      await request(app.getHttpServer())
        .get(`/api/v1/memberships/${membershipA1Id}`)
        .set('Authorization', `Bearer ${cashierNullBranchToken}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(403);
    });

    it('enforces cafe scope for branch-assigned MANAGER and allows tenant-wide MANAGER & OWNER', async () => {
      const mgrOk = await request(app.getHttpServer())
        .get(`/api/v1/memberships/cafe/${cafeA1Id}`)
        .set('Authorization', `Bearer ${mgrBranch1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(200);
      expect(mgrOk.body.data[0].customer.email).toBe(customer1Email.toLowerCase());

      await request(app.getHttpServer())
        .get(`/api/v1/memberships/cafe/${cafeA2Id}`)
        .set('Authorization', `Bearer ${mgrBranch1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(403);

      await request(app.getHttpServer())
        .get(`/api/v1/memberships/cafe/${cafeA2Id}`)
        .set('Authorization', `Bearer ${mgrTenantWideToken}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(200);

      await request(app.getHttpServer())
        .get(`/api/v1/memberships/cafe/${cafeB1Id}`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(404);
    });

    it('denies CASHIER access to membership details of another cafe (403)', async () => {
      await request(app.getHttpServer())
        .get(`/api/v1/memberships/${membershipA2Id}`)
        .set('Authorization', `Bearer ${cashierB1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(403);
    });
  });

  describe('RBAC: Manager cannot assign OWNER role & scoped mutations', () => {
    it('rejects MANAGER attempting to add OWNER staff (403)', async () => {
      await request(app.getHttpServer())
        .post(`/api/v1/tenants/${tenantAId}/members`)
        .set('Authorization', `Bearer ${mgrTenantWideToken}`)
        .set('X-Tenant-Id', tenantAId)
        .send({ identifier: ownerBEmail, role: 'OWNER' })
        .expect(403);
    });

    it('denies branch-assigned MANAGER from updating membership status in another cafe (403) and allows own cafe (200)', async () => {
      await request(app.getHttpServer())
        .patch(`/api/v1/memberships/${membershipA2Id}/status`)
        .set('Authorization', `Bearer ${mgrBranch1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .send({ status: 'SUSPENDED' })
        .expect(403);

      const ok = await request(app.getHttpServer())
        .patch(`/api/v1/memberships/${membershipA1Id}/status`)
        .set('Authorization', `Bearer ${mgrBranch1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .send({ status: 'SUSPENDED' })
        .expect(200);
      expect(ok.body.status).toBe('SUSPENDED');

      await request(app.getHttpServer())
        .patch(`/api/v1/memberships/${membershipA1Id}/status`)
        .set('Authorization', `Bearer ${mgrBranch1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .send({ status: 'ACTIVE' })
        .expect(200);
    });

    it('denies branch-assigned MANAGER from updating another branch (403) and allows own branch (200)', async () => {
      await request(app.getHttpServer())
        .patch(`/api/v1/branches/${branchA1_2Id}`)
        .set('Authorization', `Bearer ${mgrBranch1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .send({ name: 'Hijacked Branch' })
        .expect(403);

      const ok = await request(app.getHttpServer())
        .patch(`/api/v1/branches/${branchA1_1Id}`)
        .set('Authorization', `Bearer ${mgrBranch1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .send({ geofenceRadius: 250 })
        .expect(200);
      expect(ok.body.geofenceRadius).toBe(250);
    });

    it('allows OWNER to update staff role/status and clear branchId to null, while denying MANAGER (403)', async () => {
      const membersRes = await request(app.getHttpServer())
        .get(`/api/v1/tenants/${tenantAId}/members?limit=50`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(200);

      const mgrBranchMember = membersRes.body.data.find(
        (m: any) => m.user.email === mgrBranch1Email.toLowerCase(),
      );
      expect(mgrBranchMember).toBeDefined();

      // MANAGER cannot PATCH tenant members
      await request(app.getHttpServer())
        .patch(`/api/v1/tenants/${tenantAId}/members/${mgrBranchMember.id}`)
        .set('Authorization', `Bearer ${mgrTenantWideToken}`)
        .set('X-Tenant-Id', tenantAId)
        .send({ status: 'SUSPENDED' })
        .expect(403);

      // OWNER can clear branchId to null and restore it
      const cleared = await request(app.getHttpServer())
        .patch(`/api/v1/tenants/${tenantAId}/members/${mgrBranchMember.id}`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('X-Tenant-Id', tenantAId)
        .send({ branchId: null })
        .expect(200);
      expect(cleared.body.branchId).toBeNull();

      const restored = await request(app.getHttpServer())
        .patch(`/api/v1/tenants/${tenantAId}/members/${mgrBranchMember.id}`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('X-Tenant-Id', tenantAId)
        .send({ branchId: branchA1_1Id })
        .expect(200);
      expect(restored.body.branchId).toBe(branchA1_1Id);
    });
  });

  describe('SEC-05: HttpOnly cookie authentication, CSRF protection & refresh rotation', () => {
    it('sets HttpOnly access/refresh cookies and CSRF cookie on login, enforces CSRF on cookie-auth mutations, rotates refresh cookie, and clears cookies on logout', async () => {
      const loginRes = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ identifier: ownerAEmail, password: pass })
        .expect(200);

      const setCookies = (loginRes.headers['set-cookie'] ?? []) as unknown as string[];
      const accessCookie = setCookies.find((c) => c.startsWith('cl_access='));
      const refreshCookie = setCookies.find((c) => c.startsWith('cl_refresh='));
      const csrfCookie = setCookies.find((c) => c.startsWith('cl_csrf='));

      expect(accessCookie).toContain('HttpOnly');
      expect(accessCookie).toContain('SameSite=Lax');
      expect(refreshCookie).toContain('HttpOnly');
      expect(refreshCookie).toContain('SameSite=Lax');
      expect(csrfCookie).toBeDefined();
      expect(csrfCookie).not.toContain('HttpOnly');

      const csrfToken = loginRes.headers['x-csrf-token'] as string;
      expect(csrfToken).toBeTruthy();

      const cookieHeader = [
        accessCookie!.split(';')[0],
        refreshCookie!.split(';')[0],
        csrfCookie!.split(';')[0],
      ].join('; ');

      // GET /auth/me works via HttpOnly cookie without Authorization header
      const meRes = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Cookie', cookieHeader)
        .expect(200);
      expect(meRes.body.email).toBe(ownerAEmail.toLowerCase());

      // State-changing POST without X-CSRF-Token header is rejected (403)
      await request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .set('Cookie', cookieHeader)
        .send({})
        .expect(403);

      // State-changing POST with valid X-CSRF-Token header rotates refresh cookie
      const refreshRes = await request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .set('Cookie', cookieHeader)
        .set('X-CSRF-Token', csrfToken)
        .send({})
        .expect(200);

      const rotatedCookies = (refreshRes.headers['set-cookie'] ?? []) as unknown as string[];
      const newAccess = rotatedCookies.find((c) => c.startsWith('cl_access='))!;
      const newRefresh = rotatedCookies.find((c) => c.startsWith('cl_refresh='))!;
      const newCsrf = rotatedCookies.find((c) => c.startsWith('cl_csrf='))!;
      const newCsrfToken = refreshRes.headers['x-csrf-token'] as string;

      expect(newRefresh.split(';')[0]).not.toBe(refreshCookie!.split(';')[0]);

      const rotatedCookieHeader = [
        newAccess.split(';')[0],
        newRefresh.split(';')[0],
        newCsrf.split(';')[0],
      ].join('; ');

      // Logout via cookie + CSRF clears cookies and revokes refresh token
      const logoutRes = await request(app.getHttpServer())
        .post('/api/v1/auth/logout')
        .set('Cookie', rotatedCookieHeader)
        .set('X-CSRF-Token', newCsrfToken)
        .send({})
        .expect(200);

      const clearedCookies = (logoutRes.headers['set-cookie'] ?? []) as unknown as string[];
      expect(clearedCookies.some((c) => c.startsWith('cl_access=;'))).toBe(true);
      expect(clearedCookies.some((c) => c.startsWith('cl_refresh=;'))).toBe(true);

      // Reusing revoked refresh cookie fails (401)
      await request(app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .set('Cookie', rotatedCookieHeader)
        .set('X-CSRF-Token', newCsrfToken)
        .send({})
        .expect(401);
    });
  });
});
