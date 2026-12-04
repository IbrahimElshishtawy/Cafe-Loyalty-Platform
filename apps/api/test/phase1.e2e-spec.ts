import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/database/prisma.service';

describe('Phase 1 — Foundation E2E (Auth, Tenants, Cafes, Branches, Isolation & RBAC)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const uniqueSuffix = Date.now();
  const ownerAEmail = `owner-a-${uniqueSuffix}@test.app`;
  const ownerBEmail = `owner-b-${uniqueSuffix}@test.app`;
  const cashierAEmail = `cashier-a-${uniqueSuffix}@test.app`;

  let ownerAToken: string;
  let ownerARefresh: string;
  let ownerBToken: string;
  let cashierAToken: string;

  let tenantAId: string;
  let tenantBId: string;
  let cafeAId: string;
  let branchAId: string;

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
  });

  afterAll(async () => {
    // Cleanup test tenants and users
    if (tenantAId) {
      await prisma.tenant.deleteMany({ where: { id: tenantAId } });
    }
    if (tenantBId) {
      await prisma.tenant.deleteMany({ where: { id: tenantBId } });
    }
    await prisma.user.deleteMany({
      where: { email: { in: [ownerAEmail, ownerBEmail, cashierAEmail] } },
    });
    await app.close();
  });

  it('GET /api/v1/health returns ok', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/health')
      .expect(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.database).toBe('connected');
  });

  it('registers Owner A, Owner B, and Cashier A', async () => {
    const resA = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        fullName: 'Owner A',
        email: ownerAEmail,
        password: 'Password123!',
      })
      .expect(201);

    ownerAToken = resA.body.accessToken;
    ownerARefresh = resA.body.refreshToken;
    expect(ownerAToken).toBeDefined();
    expect(ownerARefresh).toBeDefined();

    // Duplicate registration should fail with 409
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        fullName: 'Owner A Dup',
        email: ownerAEmail,
        password: 'Password123!',
      })
      .expect(409);

    const resB = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        fullName: 'Owner B',
        email: ownerBEmail,
        password: 'Password123!',
      })
      .expect(201);
    ownerBToken = resB.body.accessToken;

    const resCashier = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        fullName: 'Cashier A',
        email: cashierAEmail,
        password: 'Password123!',
      })
      .expect(201);
    cashierAToken = resCashier.body.accessToken;
  });

  it('rotates refresh token and detects reuse', async () => {
    const rotated = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: ownerARefresh })
      .expect(200);

    expect(rotated.body.accessToken).toBeDefined();
    expect(rotated.body.refreshToken).not.toBe(ownerARefresh);

    // Wait past the 250ms concurrent-race grace window, then reusing the old revoked refresh token must fail with 401
    await new Promise((r) => setTimeout(r, 300));
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: ownerARefresh })
      .expect(401);

    // Re-login Owner A to get a fresh session
    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: ownerAEmail, password: 'Password123!' })
      .expect(200);
    ownerAToken = loginRes.body.accessToken;
  });

  it('creates Tenant A, Cafe A, and Branch A', async () => {
    const tenantRes = await request(app.getHttpServer())
      .post('/api/v1/tenants')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        name: 'Coffee House A',
        slug: `coffee-house-a-${uniqueSuffix}`,
        planCode: 'starter',
      })
      .expect(201);
    tenantAId = tenantRes.body.id;

    const cafeRes = await request(app.getHttpServer())
      .post('/api/v1/cafes')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('X-Tenant-Id', tenantAId)
      .send({
        name: 'House A Roasters',
        amountPerPoint: 10,
        minRedeemPoints: 50,
      })
      .expect(201);
    cafeAId = cafeRes.body.id;
    expect(cafeRes.body.loyaltyRule).toBeDefined();

    const branchRes = await request(app.getHttpServer())
      .post(`/api/v1/cafes/${cafeAId}/branches`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('X-Tenant-Id', tenantAId)
      .send({
        name: 'Zamalek Branch',
        address: '26th of July St, Zamalek',
        latitude: 30.0609,
        longitude: 31.2197,
        geofenceRadius: 200,
      })
      .expect(201);
    branchAId = branchRes.body.id;

    // Starter plan allows max 1 branch — second branch should fail with 403
    await request(app.getHttpServer())
      .post(`/api/v1/cafes/${cafeAId}/branches`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('X-Tenant-Id', tenantAId)
      .send({ name: 'Second Branch Should Fail' })
      .expect(403);
  });

  it('enforces strict Cross-Tenant Isolation between Tenant A and Tenant B', async () => {
    const tenantBRes = await request(app.getHttpServer())
      .post('/api/v1/tenants')
      .set('Authorization', `Bearer ${ownerBToken}`)
      .send({
        name: 'Coffee House B',
        slug: `coffee-house-b-${uniqueSuffix}`,
      })
      .expect(201);
    tenantBId = tenantBRes.body.id;

    // Owner B trying to pass Tenant A's X-Tenant-Id must be denied (403)
    await request(app.getHttpServer())
      .get('/api/v1/cafes')
      .set('Authorization', `Bearer ${ownerBToken}`)
      .set('X-Tenant-Id', tenantAId)
      .expect(403);

    // Owner B using Tenant B's header trying to read Cafe A by ID must get 404
    await request(app.getHttpServer())
      .get(`/api/v1/cafes/${cafeAId}`)
      .set('Authorization', `Bearer ${ownerBToken}`)
      .set('X-Tenant-Id', tenantBId)
      .expect(404);

    // Owner B trying to modify Branch A using Tenant B's header must get 404
    await request(app.getHttpServer())
      .patch(`/api/v1/branches/${branchAId}`)
      .set('Authorization', `Bearer ${ownerBToken}`)
      .set('X-Tenant-Id', tenantBId)
      .send({ name: 'Hacked Branch' })
      .expect(404);
  });

  it('enforces RBAC: Cashier can read cafes but cannot create or edit cafes', async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/tenants/${tenantAId}/members`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('X-Tenant-Id', tenantAId)
      .send({
        identifier: cashierAEmail,
        role: 'CASHIER',
        branchId: branchAId,
      })
      .expect(201);

    // Cashier can list cafes
    const listRes = await request(app.getHttpServer())
      .get('/api/v1/cafes')
      .set('Authorization', `Bearer ${cashierAToken}`)
      .set('X-Tenant-Id', tenantAId)
      .expect(200);
    expect(listRes.body.data.length).toBe(1);

    // Cashier CANNOT create a cafe (403)
    await request(app.getHttpServer())
      .post('/api/v1/cafes')
      .set('Authorization', `Bearer ${cashierAToken}`)
      .set('X-Tenant-Id', tenantAId)
      .send({ name: 'Unauthorized Cafe' })
      .expect(403);

    // Cashier CANNOT update a cafe (403)
    await request(app.getHttpServer())
      .patch(`/api/v1/cafes/${cafeAId}`)
      .set('Authorization', `Bearer ${cashierAToken}`)
      .set('X-Tenant-Id', tenantAId)
      .send({ name: 'Unauthorized Edit' })
      .expect(403);
  });
});
