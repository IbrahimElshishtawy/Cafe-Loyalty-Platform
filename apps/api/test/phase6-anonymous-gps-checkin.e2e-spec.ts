import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import {
  LoyaltyProgramStatus,
  LoyaltyProgramType,
  PlatformRole,
  RewardType,
  TenantRole,
  TenantStatus,
  VisitStatus,
} from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import {
  CSRF_COOKIE_NAME,
  CUSTOMER_SESSION_COOKIE_NAME,
} from '../src/common/utilities/cookie.util';
import { sha256 } from '../src/common/utilities/crypto.util';
import { PrismaService } from '../src/database/prisma.service';

function extractCookieMap(res: request.Response): Record<string, string> {
  const raw = res.headers['set-cookie'];
  const list: string[] = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const map: Record<string, string> = {};
  for (const cookieStr of list) {
    const first = cookieStr.split(';')[0];
    const idx = first.indexOf('=');
    if (idx > 0) {
      map[first.slice(0, idx).trim()] = decodeURIComponent(
        first.slice(idx + 1).trim(),
      );
    }
  }
  return map;
}

function buildCookieHeader(cookies: Record<string, string>): string {
  return Object.entries(cookies)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('; ');
}

describe('Phase 6: Anonymous Customer, Static QR, GPS Verification & Cashier Fallback (PostgreSQL E2E)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const createdUserIds: string[] = [];
  const createdTenantIds: string[] = [];
  const suffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const staffPassword = 'Password123!';

  // Tenant A (Cafe A with Branch A1 & Branch A2)
  let tenantAId: string;
  let cafeAId: string;
  let cafeAPublicCode: string;
  let branchA1Id: string;
  let branchA1PublicCode: string;
  let branchA2Id: string;
  let branchA2PublicCode: string;
  let programAId: string;
  let rewardAId: string;

  // Tenant B (Cafe B with Branch B1)
  let tenantBId: string;
  let cafeBId: string;
  let cafeBPublicCode: string;
  let branchB1Id: string;
  let branchB1PublicCode: string;

  // Staff tokens
  let ownerAToken: string;
  let cashierA1Token: string;
  let cashierA2Token: string;
  let ownerBToken: string;

  const BRANCH_A1_LAT = 30.0444;
  const BRANCH_A1_LON = 31.2357;
  const BRANCH_B1_LAT = 30.0626;
  const BRANCH_B1_LON = 31.2197;

  async function createStaffAndLogin(
    email: string,
    fullName: string,
    tenantId: string,
    role: TenantRole,
    branchId: string | null = null,
  ) {
    const hash = await bcrypt.hash(staffPassword, 10);
    const user = await prisma.user.create({
      data: {
        fullName,
        email,
        passwordHash: hash,
        platformRole: PlatformRole.USER,
      },
    });
    createdUserIds.push(user.id);

    await prisma.tenantMember.create({
      data: { tenantId, userId: user.id, role, branchId },
    });

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: email, password: staffPassword })
      .expect(200);

    return { userId: user.id, token: loginRes.body.accessToken as string };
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

    // Seed Tenant A
    const tenantA = await prisma.tenant.create({
      data: {
        name: `Phase6 Tenant A ${suffix}`,
        slug: `p6-tenant-a-${suffix}`,
        status: TenantStatus.ACTIVE,
      },
    });
    tenantAId = tenantA.id;
    createdTenantIds.push(tenantAId);

    cafeAPublicCode = `cf_a_${suffix.slice(-8)}`;
    const cafeA = await prisma.cafe.create({
      data: {
        tenantId: tenantAId,
        publicCode: cafeAPublicCode,
        name: 'Roast & Bean A',
      },
    });
    cafeAId = cafeA.id;

    branchA1PublicCode = `br_a1_${suffix.slice(-8)}`;
    const branchA1 = await prisma.branch.create({
      data: {
        tenantId: tenantAId,
        cafeId: cafeAId,
        publicCode: branchA1PublicCode,
        name: 'Zamalek Branch',
        latitude: BRANCH_A1_LAT,
        longitude: BRANCH_A1_LON,
        checkinRadiusMeters: 50,
        checkinMaxAccuracyMeters: 50,
        checkinMaxLocationAgeSeconds: 15,
        checkinChallengeTtlSeconds: 120,
      },
    });
    branchA1Id = branchA1.id;

    branchA2PublicCode = `br_a2_${suffix.slice(-8)}`;
    const branchA2 = await prisma.branch.create({
      data: {
        tenantId: tenantAId,
        cafeId: cafeAId,
        publicCode: branchA2PublicCode,
        name: 'Maadi Branch',
        latitude: 29.9602,
        longitude: 31.2569,
      },
    });
    branchA2Id = branchA2.id;

    const programA = await prisma.loyaltyProgram.create({
      data: {
        tenantId: tenantAId,
        cafeId: cafeAId,
        name: 'Cafe A Points Club',
        type: LoyaltyProgramType.POINTS_BASED,
        status: LoyaltyProgramStatus.ACTIVE,
        version: 1,
        configuration: {
          amountPerPoint: '10.00',
          pointsPerUnit: 1,
          pointsPerVisit: 25,
          minPurchaseAmount: '0.00',
          roundingPolicy: 'FLOOR',
          pointsExpiryDays: 30,
          minRedeemPoints: 10,
          maxRedeemPointsPerPurchase: null,
          currency: 'EGP',
        },
      },
    });
    programAId = programA.id;

    const rewardA = await prisma.reward.create({
      data: {
        tenantId: tenantAId,
        cafeId: cafeAId,
        loyaltyProgramId: programAId,
        name: 'Free Espresso',
        rewardType: RewardType.FREE_ITEM,
        pointsRequired: 20,
      },
    });
    rewardAId = rewardA.id;

    // Seed Tenant B
    const tenantB = await prisma.tenant.create({
      data: {
        name: `Phase6 Tenant B ${suffix}`,
        slug: `p6-tenant-b-${suffix}`,
        status: TenantStatus.ACTIVE,
      },
    });
    tenantBId = tenantB.id;
    createdTenantIds.push(tenantBId);

    cafeBPublicCode = `cf_b_${suffix.slice(-8)}`;
    const cafeB = await prisma.cafe.create({
      data: {
        tenantId: tenantBId,
        publicCode: cafeBPublicCode,
        name: 'Brew Lab B',
      },
    });
    cafeBId = cafeB.id;

    branchB1PublicCode = `br_b1_${suffix.slice(-8)}`;
    const branchB1 = await prisma.branch.create({
      data: {
        tenantId: tenantBId,
        cafeId: cafeBId,
        publicCode: branchB1PublicCode,
        name: 'Downtown Branch',
        latitude: BRANCH_B1_LAT,
        longitude: BRANCH_B1_LON,
      },
    });
    branchB1Id = branchB1.id;

    await prisma.loyaltyProgram.create({
      data: {
        tenantId: tenantBId,
        cafeId: cafeBId,
        name: 'Cafe B Points Club',
        type: LoyaltyProgramType.POINTS_BASED,
        status: LoyaltyProgramStatus.ACTIVE,
        version: 1,
        configuration: {
          amountPerPoint: '10.00',
          pointsPerUnit: 1,
          pointsPerVisit: 15,
          minPurchaseAmount: '0.00',
          roundingPolicy: 'FLOOR',
          pointsExpiryDays: 60,
          minRedeemPoints: 10,
          maxRedeemPointsPerPurchase: null,
          currency: 'EGP',
        },
      },
    });

    // Seed staff
    ownerAToken = (
      await createStaffAndLogin(
        `owner-a-${suffix}@test.local`,
        'Owner A',
        tenantAId,
        TenantRole.OWNER,
      )
    ).token;

    cashierA1Token = (
      await createStaffAndLogin(
        `cashier-a1-${suffix}@test.local`,
        'Cashier A1',
        tenantAId,
        TenantRole.CASHIER,
        branchA1Id,
      )
    ).token;

    cashierA2Token = (
      await createStaffAndLogin(
        `cashier-a2-${suffix}@test.local`,
        'Cashier A2',
        tenantAId,
        TenantRole.CASHIER,
        branchA2Id,
      )
    ).token;

    ownerBToken = (
      await createStaffAndLogin(
        `owner-b-${suffix}@test.local`,
        'Owner B',
        tenantBId,
        TenantRole.OWNER,
      )
    ).token;
  });

  afterAll(async () => {
    if (createdTenantIds.length > 0) {
      await prisma.tenant.deleteMany({ where: { id: { in: createdTenantIds } } });
    }
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    await app.close();
  });

  // -------------------------------------------------------------------------
  // 1, 2, 3, 4, 5: Anonymous Registration, Session Security, Expiration, Rotation, Duplicate Prevention
  // -------------------------------------------------------------------------

  it('1-5. Anonymous registration, HttpOnly cookie, hash-only DB storage, CSRF, rotation, reuse revocation, expiration & duplicate prevention', async () => {
    const regKey = `reg_${randomUUID()}`;
    const regRes = await request(app.getHttpServer())
      .post('/api/v1/customer-auth/register')
      .send({ displayName: 'Omar Guest', idempotencyKey: regKey })
      .expect(201);

    // Body must NEVER expose raw session token or customerId as credential
    expect(regRes.body.sessionToken).toBeUndefined();
    expect(regRes.body.customer.displayName).toBe('Omar Guest');
    expect(regRes.body.customer.isAnonymous).toBe(true);

    const setCookieHeader = regRes.headers['set-cookie'] as unknown as string[];
    const sessionCookieLine = setCookieHeader.find((c) =>
      c.startsWith(`${CUSTOMER_SESSION_COOKIE_NAME}=`),
    );
    expect(sessionCookieLine).toBeDefined();
    expect(sessionCookieLine).toContain('HttpOnly');

    const cookies = extractCookieMap(regRes);
    const rawToken = cookies[CUSTOMER_SESSION_COOKIE_NAME];
    const csrfToken = cookies[CSRF_COOKIE_NAME];
    expect(rawToken).toBeTruthy();
    expect(csrfToken).toBeTruthy();

    // DB stores ONLY SHA-256 hash of session token
    const storedSession = await prisma.anonymousSession.findUnique({
      where: { tokenHash: sha256(rawToken) },
    });
    expect(storedSession).not.toBeNull();
    expect(storedSession!.tokenHash).not.toBe(rawToken);
    expect(storedSession!.customerId).toBeTruthy();
    createdUserIds.push(storedSession!.customerId!);

    // Duplicate registration retry with same idempotencyKey does NOT create a second user
    const beforeCount = await prisma.user.count({
      where: { fullName: 'Omar Guest', isAnonymous: true },
    });
    const dupRes = await request(app.getHttpServer())
      .post('/api/v1/customer-auth/register')
      .send({ displayName: 'Omar Guest', idempotencyKey: regKey })
      .expect(201);
    expect(dupRes.body.idempotentReplay).toBe(true);
    const afterCount = await prisma.user.count({
      where: { fullName: 'Omar Guest', isAnonymous: true },
    });
    expect(afterCount).toBe(beforeCount);

    // CSRF protection: state-changing request with cookie but WITHOUT X-CSRF-Token is rejected (403)
    await request(app.getHttpServer())
      .post('/api/v1/customer-auth/rotate')
      .set('Cookie', buildCookieHeader(cookies))
      .expect(403);

    // Valid rotation with X-CSRF-Token succeeds and issues a new token
    const rotRes = await request(app.getHttpServer())
      .post('/api/v1/customer-auth/rotate')
      .set('Cookie', buildCookieHeader(cookies))
      .set('X-CSRF-Token', csrfToken)
      .expect(200);
    const rotatedCookies = extractCookieMap(rotRes);
    const rotatedToken = rotatedCookies[CUSTOMER_SESSION_COOKIE_NAME];
    expect(rotatedToken).toBeTruthy();
    expect(rotatedToken).not.toBe(rawToken);

    // Replaying the OLD rotated token detects reuse and revokes the ENTIRE session family
    await request(app.getHttpServer())
      .post('/api/v1/customer-auth/rotate')
      .set('Cookie', buildCookieHeader(cookies))
      .set('X-CSRF-Token', csrfToken)
      .expect(401);

    // Now even the rotatedToken is revoked due to family-scoped reuse detection
    await request(app.getHttpServer())
      .get('/api/v1/memberships/me')
      .set('Cookie', buildCookieHeader(rotatedCookies))
      .expect(401);

    // Session expiration test
    const expReg = await request(app.getHttpServer())
      .post('/api/v1/customer-auth/register')
      .send({ displayName: 'Expiring Guest' })
      .expect(201);
    const expCookies = extractCookieMap(expReg);
    const expSession = await prisma.anonymousSession.findUniqueOrThrow({
      where: { tokenHash: sha256(expCookies[CUSTOMER_SESSION_COOKIE_NAME]) },
    });
    createdUserIds.push(expSession.customerId!);
    await prisma.anonymousSession.update({
      where: { id: expSession.id },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });
    await request(app.getHttpServer())
      .get('/api/v1/memberships/me')
      .set('Cookie', buildCookieHeader(expCookies))
      .expect(401);
  });

  // -------------------------------------------------------------------------
  // 6, 7, 9, 10, 11, 12, 13, 19, 20, 21: GPS Verification, Challenges, Concurrency & Atomic Points
  // -------------------------------------------------------------------------

  it('6, 7, 9-13, 19-21. Static QR landing, pre-session, GPS validation rejections, challenge expiry/reuse, concurrency & atomic points', async () => {
    // Public QR landing resolves without secrets
    const qrRes = await request(app.getHttpServer())
      .get(`/api/v1/checkin/qr/${cafeAPublicCode}/${branchA1PublicCode}`)
      .expect(200);
    expect(qrRes.body.cafe.name).toBe('Roast & Bean A');
    expect(qrRes.body.branch.gpsConfigured).toBe(true);
    expect(qrRes.body.loyaltyProgram.active).toBe(true);
    expect(qrRes.body.loyaltyProgram.pointsPerVisit).toBe(25);
    expect(qrRes.body.checkinConfig.allowedRadiusMeters).toBe(50);

    // Pre-registration session does NOT create a User row yet
    const preRes = await request(app.getHttpServer())
      .post('/api/v1/customer-auth/pre-session')
      .send({ displayName: 'Nadia GPS' })
      .expect(200);
    const cookies = extractCookieMap(preRes);
    const csrf = cookies[CSRF_COOKIE_NAME];
    const preSession = await prisma.anonymousSession.findUniqueOrThrow({
      where: { tokenHash: sha256(cookies[CUSTOMER_SESSION_COOKIE_NAME]) },
    });
    expect(preSession.customerId).toBeNull();

    // Create challenge
    const chRes = await request(app.getHttpServer())
      .post('/api/v1/checkin/challenges')
      .set('Cookie', buildCookieHeader(cookies))
      .set('X-CSRF-Token', csrf)
      .send({ cafeCode: cafeAPublicCode, branchCode: branchA1PublicCode })
      .expect(201);
    const challengeId = chRes.body.challengeId as string;

    // 9. Invalid coordinates (Null Island)
    const invRes = await request(app.getHttpServer())
      .post('/api/v1/checkin/gps')
      .set('Cookie', buildCookieHeader(cookies))
      .set('X-CSRF-Token', csrf)
      .send({
        challengeId,
        latitude: 0,
        longitude: 0,
        accuracyMeters: 10,
        capturedAt: new Date().toISOString(),
        idempotencyKey: `inv_${randomUUID()}`,
      })
      .expect(400);
    expect(invRes.body.code).toBe('INVALID_COORDINATES');

    // 10. Poor accuracy (> 50m)
    const accRes = await request(app.getHttpServer())
      .post('/api/v1/checkin/gps')
      .set('Cookie', buildCookieHeader(cookies))
      .set('X-CSRF-Token', csrf)
      .send({
        challengeId,
        latitude: BRANCH_A1_LAT,
        longitude: BRANCH_A1_LON,
        accuracyMeters: 85,
        capturedAt: new Date().toISOString(),
        idempotencyKey: `acc_${randomUUID()}`,
      })
      .expect(400);
    expect(accRes.body.code).toBe('POOR_ACCURACY');

    // 11. Stale location (> 15s old)
    const staleRes = await request(app.getHttpServer())
      .post('/api/v1/checkin/gps')
      .set('Cookie', buildCookieHeader(cookies))
      .set('X-CSRF-Token', csrf)
      .send({
        challengeId,
        latitude: BRANCH_A1_LAT,
        longitude: BRANCH_A1_LON,
        accuracyMeters: 12,
        capturedAt: new Date(Date.now() - 30_000).toISOString(),
        idempotencyKey: `stale_${randomUUID()}`,
      })
      .expect(400);
    expect(staleRes.body.code).toBe('STALE_LOCATION');

    // 7. Outside radius (> 50m)
    const outRes = await request(app.getHttpServer())
      .post('/api/v1/checkin/gps')
      .set('Cookie', buildCookieHeader(cookies))
      .set('X-CSRF-Token', csrf)
      .send({
        challengeId,
        latitude: BRANCH_A1_LAT + 0.002, // ~222m away
        longitude: BRANCH_A1_LON,
        accuracyMeters: 12,
        capturedAt: new Date().toISOString(),
        idempotencyKey: `out_${randomUUID()}`,
      })
      .expect(400);
    expect(outRes.body.code).toBe('OUTSIDE_RADIUS');

    // 12. Expired challenge
    await prisma.visitChallenge.update({
      where: { id: challengeId },
      data: { expiresAt: new Date(Date.now() - 5_000) },
    });
    const expChRes = await request(app.getHttpServer())
      .post('/api/v1/checkin/gps')
      .set('Cookie', buildCookieHeader(cookies))
      .set('X-CSRF-Token', csrf)
      .send({
        challengeId,
        latitude: BRANCH_A1_LAT,
        longitude: BRANCH_A1_LON,
        accuracyMeters: 12,
        capturedAt: new Date().toISOString(),
        idempotencyKey: `exp_${randomUUID()}`,
      })
      .expect(400);
    expect(expChRes.body.code).toBe('CHALLENGE_EXPIRED');

    // Create fresh challenge for concurrent check-in test
    const ch2Res = await request(app.getHttpServer())
      .post('/api/v1/checkin/challenges')
      .set('Cookie', buildCookieHeader(cookies))
      .set('X-CSRF-Token', csrf)
      .send({ cafeCode: cafeAPublicCode, branchCode: branchA1PublicCode })
      .expect(201);
    const challenge2Id = ch2Res.body.challengeId as string;

    // 6, 20, 21. Concurrent GPS check-in requests (5 simultaneous requests with same idempotencyKey)
    const sharedKey = `gps_conc_${randomUUID()}`;
    const concurrentResults = await Promise.all(
      Array.from({ length: 5 }).map(() =>
        request(app.getHttpServer())
          .post('/api/v1/checkin/gps')
          .set('Cookie', buildCookieHeader(cookies))
          .set('X-CSRF-Token', csrf)
          .send({
            challengeId: challenge2Id,
            latitude: BRANCH_A1_LAT + 0.0001, // ~11m away
            longitude: BRANCH_A1_LON,
            accuracyMeters: 15,
            capturedAt: new Date().toISOString(),
            idempotencyKey: sharedKey,
            displayName: 'Nadia GPS',
          }),
      ),
    );

    const successes = concurrentResults.filter((r) => r.status === 200);
    expect(successes.length).toBeGreaterThanOrEqual(1);
    const primary = successes[0].body;
    expect(primary.visit.status).toBe(VisitStatus.CONFIRMED);
    expect(primary.visit.pointsAwarded).toBe(25);

    // Reload materialized customer from session
    const updatedSession = await prisma.anonymousSession.findUniqueOrThrow({
      where: { id: preSession.id },
    });
    expect(updatedSession.customerId).toBeTruthy();
    const nadiaId = updatedSession.customerId!;
    createdUserIds.push(nadiaId);

    // Exactly 1 visit, 1 loyalty transaction, 1 point bucket, balance === 25
    const visitCount = await prisma.customerVisit.count({
      where: { customerId: nadiaId, cafeId: cafeAId },
    });
    expect(visitCount).toBe(1);

    const account = await prisma.loyaltyAccount.findUniqueOrThrow({
      where: { cafeId_customerId: { cafeId: cafeAId, customerId: nadiaId } },
    });
    expect(account.pointsBalance).toBe(25);

    const bucketCount = await prisma.loyaltyPointBucket.count({
      where: { loyaltyAccountId: account.id },
    });
    expect(bucketCount).toBe(1);

    // 13. Reused challenge with a DIFFERENT idempotencyKey is rejected (409)
    const reuseRes = await request(app.getHttpServer())
      .post('/api/v1/checkin/gps')
      .set('Cookie', buildCookieHeader(cookies))
      .set('X-CSRF-Token', csrf)
      .send({
        challengeId: challenge2Id,
        latitude: BRANCH_A1_LAT,
        longitude: BRANCH_A1_LON,
        accuracyMeters: 10,
        capturedAt: new Date().toISOString(),
        idempotencyKey: `reuse_${randomUUID()}`,
      })
      .expect(409);
    expect(reuseRes.body.code).toBe('CHALLENGE_ALREADY_USED');

    // 19. Duplicate visit prevention (new challenge within cooldown window -> 409)
    const ch3Res = await request(app.getHttpServer())
      .post('/api/v1/checkin/challenges')
      .set('Cookie', buildCookieHeader(cookies))
      .set('X-CSRF-Token', csrf)
      .send({ cafeCode: cafeAPublicCode, branchCode: branchA1PublicCode })
      .expect(201);
    const dupVisitRes = await request(app.getHttpServer())
      .post('/api/v1/checkin/gps')
      .set('Cookie', buildCookieHeader(cookies))
      .set('X-CSRF-Token', csrf)
      .send({
        challengeId: ch3Res.body.challengeId,
        latitude: BRANCH_A1_LAT,
        longitude: BRANCH_A1_LON,
        accuracyMeters: 10,
        capturedAt: new Date().toISOString(),
        idempotencyKey: `dup_cool_${randomUUID()}`,
      })
      .expect(409);
    expect(dupVisitRes.body.code).toBe('DUPLICATE_VISIT_COOLDOWN');
  });

  // -------------------------------------------------------------------------
  // 8, 14, 15, 16, 17, 18: Cashier Fallback, Branch Auth, Pass Expiry/Reuse/Session-Binding
  // -------------------------------------------------------------------------

  it('8, 14-18. Cashier fallback: branch authorization, cross-branch denial, expired pass, reused pass & session-bound pass', async () => {
    // Customer A starts pre-session & creates challenge at Branch A1
    const regA = await request(app.getHttpServer())
      .post('/api/v1/customer-auth/register')
      .send({ displayName: 'Kareem Fallback' })
      .expect(201);
    const cookiesA = extractCookieMap(regA);
    const csrfA = cookiesA[CSRF_COOKIE_NAME];
    const sessA = await prisma.anonymousSession.findUniqueOrThrow({
      where: { tokenHash: sha256(cookiesA[CUSTOMER_SESSION_COOKIE_NAME]) },
    });
    createdUserIds.push(sessA.customerId!);

    // Customer B (separate session for session-binding negative test)
    const regB = await request(app.getHttpServer())
      .post('/api/v1/customer-auth/register')
      .send({ displayName: 'Attacker B' })
      .expect(201);
    const cookiesB = extractCookieMap(regB);
    const csrfB = cookiesB[CSRF_COOKIE_NAME];
    const sessB = await prisma.anonymousSession.findUniqueOrThrow({
      where: { tokenHash: sha256(cookiesB[CUSTOMER_SESSION_COOKIE_NAME]) },
    });
    createdUserIds.push(sessB.customerId!);

    const chRes = await request(app.getHttpServer())
      .post('/api/v1/checkin/challenges')
      .set('Cookie', buildCookieHeader(cookiesA))
      .set('X-CSRF-Token', csrfA)
      .send({ cafeCode: cafeAPublicCode, branchCode: branchA1PublicCode })
      .expect(201);
    const challengeId = chRes.body.challengeId as string;

    const fbRes = await request(app.getHttpServer())
      .post('/api/v1/checkin/fallback/qr')
      .set('Cookie', buildCookieHeader(cookiesA))
      .set('X-CSRF-Token', csrfA)
      .send({ challengeId })
      .expect(200);
    const fallbackCode = fbRes.body.fallbackCode as string;

    // 14. Customer cannot issue a Visit Pass themselves
    await request(app.getHttpServer())
      .post('/api/v1/checkin/fallback/issue-pass')
      .set('Cookie', buildCookieHeader(cookiesA))
      .set('X-CSRF-Token', csrfA)
      .set('X-Tenant-Id', tenantAId)
      .send({ fallbackCode })
      .expect(403);

    // 15. Cross-branch access denial: Cashier A2 (Maadi) CANNOT issue pass for Branch A1 (Zamalek)
    await request(app.getHttpServer())
      .post('/api/v1/checkin/fallback/issue-pass')
      .set('Authorization', `Bearer ${cashierA2Token}`)
      .set('X-Tenant-Id', tenantAId)
      .send({ fallbackCode })
      .expect(403);

    // 15b. Cross-tenant access denial: Owner B CANNOT issue pass for Tenant A
    await request(app.getHttpServer())
      .post('/api/v1/checkin/fallback/issue-pass')
      .set('Authorization', `Bearer ${ownerBToken}`)
      .set('X-Tenant-Id', tenantBId)
      .send({ fallbackCode })
      .expect(403);

    // Authorized Cashier A1 issues single-use Visit Pass
    const passRes = await request(app.getHttpServer())
      .post('/api/v1/checkin/fallback/issue-pass')
      .set('Authorization', `Bearer ${cashierA1Token}`)
      .set('X-Tenant-Id', tenantAId)
      .send({ fallbackCode })
      .expect(201);
    const passToken = passRes.body.passToken as string;
    expect(passToken).toBeTruthy();

    // 18. Session-bound Visit Pass: Customer B CANNOT redeem Customer A's Visit Pass
    const hijackRes = await request(app.getHttpServer())
      .post('/api/v1/checkin/fallback/redeem')
      .set('Cookie', buildCookieHeader(cookiesB))
      .set('X-CSRF-Token', csrfB)
      .send({ passToken, idempotencyKey: `hijack_${randomUUID()}` })
      .expect(403);
    expect(hijackRes.body.code).toBe('PASS_SESSION_MISMATCH');

    // 8. Customer A redeems their Visit Pass atomically -> visit confirmed + 25 points awarded
    const redeemKey = `fb_redeem_${randomUUID()}`;
    const redeemRes = await request(app.getHttpServer())
      .post('/api/v1/checkin/fallback/redeem')
      .set('Cookie', buildCookieHeader(cookiesA))
      .set('X-CSRF-Token', csrfA)
      .send({ passToken, idempotencyKey: redeemKey })
      .expect(200);
    expect(redeemRes.body.visit.status).toBe(VisitStatus.CONFIRMED);
    expect(redeemRes.body.visit.pointsAwarded).toBe(25);
    expect(redeemRes.body.newPointsBalance).toBe(25);

    // 17. Reused Visit Pass with different idempotencyKey -> 409 PASS_ALREADY_USED
    const reusePassRes = await request(app.getHttpServer())
      .post('/api/v1/checkin/fallback/redeem')
      .set('Cookie', buildCookieHeader(cookiesA))
      .set('X-CSRF-Token', csrfA)
      .send({ passToken, idempotencyKey: `fb_reuse_${randomUUID()}` })
      .expect(409);
    expect(reusePassRes.body.code).toBe('PASS_ALREADY_USED');

    // 16. Expired Visit Pass -> 400 PASS_EXPIRED
    const chExp = await request(app.getHttpServer())
      .post('/api/v1/checkin/challenges')
      .set('Cookie', buildCookieHeader(cookiesB))
      .set('X-CSRF-Token', csrfB)
      .send({ cafeCode: cafeAPublicCode, branchCode: branchA1PublicCode })
      .expect(201);
    const fbExp = await request(app.getHttpServer())
      .post('/api/v1/checkin/fallback/qr')
      .set('Cookie', buildCookieHeader(cookiesB))
      .set('X-CSRF-Token', csrfB)
      .send({ challengeId: chExp.body.challengeId })
      .expect(200);
    const passExp = await request(app.getHttpServer())
      .post('/api/v1/checkin/fallback/issue-pass')
      .set('Authorization', `Bearer ${cashierA1Token}`)
      .set('X-Tenant-Id', tenantAId)
      .send({ fallbackCode: fbExp.body.fallbackCode })
      .expect(201);

    await prisma.visitPass.update({
      where: { id: passExp.body.passId },
      data: { expiresAt: new Date(Date.now() - 5_000) },
    });

    const expRedeemRes = await request(app.getHttpServer())
      .post('/api/v1/checkin/fallback/redeem')
      .set('Cookie', buildCookieHeader(cookiesB))
      .set('X-CSRF-Token', csrfB)
      .send({
        passToken: passExp.body.passToken,
        idempotencyKey: `fb_exp_${randomUUID()}`,
      })
      .expect(400);
    expect(expRedeemRes.body.code).toBe('PASS_EXPIRED');
  });

  // -------------------------------------------------------------------------
  // 22, 23, 24, 25: Cross-Cafe Wallet Isolation, FIFO Redemption & Audit Completeness
  // -------------------------------------------------------------------------

  it('22-25. Cross-cafe wallet isolation, existing FIFO redemption protection & audit log completeness', async () => {
    // One global anonymous customer checks into Cafe A AND Cafe B
    const reg = await request(app.getHttpServer())
      .post('/api/v1/customer-auth/register')
      .send({ displayName: 'Salma MultiCafe' })
      .expect(201);
    const cookies = extractCookieMap(reg);
    const csrf = cookies[CSRF_COOKIE_NAME];
    const sess = await prisma.anonymousSession.findUniqueOrThrow({
      where: { tokenHash: sha256(cookies[CUSTOMER_SESSION_COOKIE_NAME]) },
    });
    const salmaId = sess.customerId!;
    createdUserIds.push(salmaId);

    // Check in at Cafe A (earns 25 pts)
    const chA = await request(app.getHttpServer())
      .post('/api/v1/checkin/challenges')
      .set('Cookie', buildCookieHeader(cookies))
      .set('X-CSRF-Token', csrf)
      .send({ cafeCode: cafeAPublicCode, branchCode: branchA1PublicCode })
      .expect(201);
    await request(app.getHttpServer())
      .post('/api/v1/checkin/gps')
      .set('Cookie', buildCookieHeader(cookies))
      .set('X-CSRF-Token', csrf)
      .send({
        challengeId: chA.body.challengeId,
        latitude: BRANCH_A1_LAT,
        longitude: BRANCH_A1_LON,
        accuracyMeters: 10,
        capturedAt: new Date().toISOString(),
        idempotencyKey: `mc_a_${randomUUID()}`,
      })
      .expect(200);

    // Check in at Cafe B (earns 15 pts; branches are ~2.5km apart so within 5km threshold)
    const chB = await request(app.getHttpServer())
      .post('/api/v1/checkin/challenges')
      .set('Cookie', buildCookieHeader(cookies))
      .set('X-CSRF-Token', csrf)
      .send({ cafeCode: cafeBPublicCode, branchCode: branchB1PublicCode })
      .expect(201);
    await request(app.getHttpServer())
      .post('/api/v1/checkin/gps')
      .set('Cookie', buildCookieHeader(cookies))
      .set('X-CSRF-Token', csrf)
      .send({
        challengeId: chB.body.challengeId,
        latitude: BRANCH_B1_LAT,
        longitude: BRANCH_B1_LON,
        accuracyMeters: 10,
        capturedAt: new Date().toISOString(),
        idempotencyKey: `mc_b_${randomUUID()}`,
      })
      .expect(200);

    // 22. Verify separate isolated wallets per cafe
    const statusA = await request(app.getHttpServer())
      .get(`/api/v1/loyalty/status/cafe/${cafeAId}`)
      .set('Cookie', buildCookieHeader(cookies))
      .expect(200);
    const statusB = await request(app.getHttpServer())
      .get(`/api/v1/loyalty/status/cafe/${cafeBId}`)
      .set('Cookie', buildCookieHeader(cookies))
      .expect(200);

    expect(statusA.body.pointsWallet.currentBalance).toBe(25);
    expect(statusB.body.pointsWallet.currentBalance).toBe(15);

    // Cross-tenant isolation: Owner B cannot inspect Salma's loyalty status at Cafe A
    await request(app.getHttpServer())
      .get(`/api/v1/loyalty/customers/${salmaId}/cafe/${cafeAId}`)
      .set('Authorization', `Bearer ${ownerBToken}`)
      .set('X-Tenant-Id', tenantBId)
      .expect(404);

    // 23 & 24. Existing FIFO redemption & concurrent redemption protection on visit-earned points
    const redeemCalls = await Promise.all([
      request(app.getHttpServer())
        .post('/api/v1/rewards/redeem')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('X-Tenant-Id', tenantAId)
        .send({
          branchId: branchA1Id,
          customerId: salmaId,
          rewardId: rewardAId,
          idempotencyKey: `red1_${randomUUID()}`,
        }),
      request(app.getHttpServer())
        .post('/api/v1/rewards/redeem')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('X-Tenant-Id', tenantAId)
        .send({
          branchId: branchA1Id,
          customerId: salmaId,
          rewardId: rewardAId,
          idempotencyKey: `red2_${randomUUID()}`,
        }),
    ]);

    // Balance is 25, reward costs 20 -> exactly ONE redemption succeeds, the other fails (400 insufficient balance)!
    const succeededRedemptions = redeemCalls.filter((r) => r.status === 201);
    const failedRedemptions = redeemCalls.filter((r) => r.status === 400);
    expect(succeededRedemptions.length).toBe(1);
    expect(failedRedemptions.length).toBe(1);

    // Remaining balance at Cafe A is 5, Cafe B untouched at 15!
    const afterStatusA = await request(app.getHttpServer())
      .get(`/api/v1/loyalty/status/cafe/${cafeAId}`)
      .set('Cookie', buildCookieHeader(cookies))
      .expect(200);
    const afterStatusB = await request(app.getHttpServer())
      .get(`/api/v1/loyalty/status/cafe/${cafeBId}`)
      .set('Cookie', buildCookieHeader(cookies))
      .expect(200);
    expect(afterStatusA.body.pointsWallet.currentBalance).toBe(5);
    expect(afterStatusB.body.pointsWallet.currentBalance).toBe(15);

    // 25. Audit log completeness & zero raw customer GPS coordinates stored
    const actions = await prisma.auditLog.findMany({
      where: {
        tenantId: tenantAId,
        action: {
          in: [
            'VISIT_CHALLENGE_CREATED',
            'CHECKIN_GPS_REJECTED',
            'CHECKIN_GPS_COMPLETED',
            'FALLBACK_QR_GENERATED',
            'VISIT_PASS_ISSUED',
            'CHECKIN_CASHIER_FALLBACK_COMPLETED',
            'VISIT_PASS_SESSION_MISMATCH',
          ],
        },
      },
      select: { action: true, metadata: true },
    });

    const foundActions = new Set(actions.map((a) => a.action));
    expect(foundActions.has('VISIT_CHALLENGE_CREATED')).toBe(true);
    expect(foundActions.has('CHECKIN_GPS_REJECTED')).toBe(true);
    expect(foundActions.has('CHECKIN_GPS_COMPLETED')).toBe(true);
    expect(foundActions.has('FALLBACK_QR_GENERATED')).toBe(true);
    expect(foundActions.has('VISIT_PASS_ISSUED')).toBe(true);
    expect(foundActions.has('CHECKIN_CASHIER_FALLBACK_COMPLETED')).toBe(true);
    expect(foundActions.has('VISIT_PASS_SESSION_MISMATCH')).toBe(true);

    // Verify NO raw latitude/longitude keys exist in any audit log metadata
    for (const log of actions) {
      const meta = (log.metadata ?? {}) as Record<string, unknown>;
      expect(meta.latitude).toBeUndefined();
      expect(meta.longitude).toBeUndefined();
    }
  });
});
