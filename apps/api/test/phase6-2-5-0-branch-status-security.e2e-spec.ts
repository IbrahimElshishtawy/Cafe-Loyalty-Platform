import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { BranchStatus, PlatformRole, TenantRole } from '@prisma/client';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/database/prisma.service';

describe('Phase 6.2.5.0 — Branch Status Authorization Security E2E', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const ts = Date.now();
  const ownerAEmail = `p6250-ownera-${ts}@test.app`;
  const ownerBEmail = `p6250-ownerb-${ts}@test.app`;
  const tenantMgrEmail = `p6250-tmgr-${ts}@test.app`;
  const branchMgrEmail = `p6250-bmgr-${ts}@test.app`;
  const cashierEmail = `p6250-cashier-${ts}@test.app`;
  const superAdminEmail = `p6250-admin-${ts}@test.app`;
  const outsiderEmail = `p6250-outsider-${ts}@test.app`;

  let ownerAToken: string;
  let ownerBToken: string;
  let tenantMgrToken: string;
  let branchMgrToken: string;
  let cashierToken: string;
  let superAdminToken: string;
  let outsiderToken: string;

  let tenantAId: string;
  let tenantBId: string;
  let cafeAId: string;
  let branchA1Id: string;
  let branchA2Id: string;

  async function registerUser(email: string, fullName: string) {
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

    const ownerA = await registerUser(ownerAEmail, 'Owner A 6250');
    ownerAToken = ownerA.accessToken;

    const ownerB = await registerUser(ownerBEmail, 'Owner B 6250');
    ownerBToken = ownerB.accessToken;

    const tenantARes = await request(app.getHttpServer())
      .post('/api/v1/tenants')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        name: `Tenant A 6250 ${ts}`,
        slug: `tenant-a-6250-${ts}`,
        planCode: 'pro',
      })
      .expect(201);
    tenantAId = tenantARes.body.id;

    // Ensure Tenant A has capacity for 2 branches regardless of seeded plan defaults
    const proPlan = await prisma.subscriptionPlan.findFirst({
      where: { maxBranches: { gte: 2 } },
    });
    if (proPlan) {
      await prisma.tenant.update({
        where: { id: tenantAId },
        data: { subscriptionPlanId: proPlan.id },
      });
    } else {
      const createdPlan = await prisma.subscriptionPlan.create({
        data: {
          code: `p6250-plan-${ts}`,
          name: 'Test Plan 6250',
          maxBranches: 5,
          maxStaff: 10,
        },
      });
      await prisma.tenant.update({
        where: { id: tenantAId },
        data: { subscriptionPlanId: createdPlan.id },
      });
    }

    const tenantBRes = await request(app.getHttpServer())
      .post('/api/v1/tenants')
      .set('Authorization', `Bearer ${ownerBToken}`)
      .send({
        name: `Tenant B 6250 ${ts}`,
        slug: `tenant-b-6250-${ts}`,
      })
      .expect(201);
    tenantBId = tenantBRes.body.id;

    const cafeARes = await request(app.getHttpServer())
      .post('/api/v1/cafes')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('X-Tenant-Id', tenantAId)
      .send({ name: 'Cafe A 6250' })
      .expect(201);
    cafeAId = cafeARes.body.id;

    const b1Res = await request(app.getHttpServer())
      .post(`/api/v1/cafes/${cafeAId}/branches`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('X-Tenant-Id', tenantAId)
      .send({ name: 'Branch A1', address: 'Initial Addr 1' })
      .expect(201);
    branchA1Id = b1Res.body.id;

    const b2Res = await request(app.getHttpServer())
      .post(`/api/v1/cafes/${cafeAId}/branches`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('X-Tenant-Id', tenantAId)
      .send({ name: 'Branch A2', address: 'Initial Addr 2' })
      .expect(201);
    branchA2Id = b2Res.body.id;

    const tenantMgr = await registerUser(tenantMgrEmail, 'Tenant Mgr 6250');
    tenantMgrToken = tenantMgr.accessToken;
    await prisma.tenantMember.create({
      data: {
        tenantId: tenantAId,
        userId: tenantMgr.userId,
        role: TenantRole.MANAGER,
        branchId: null,
      },
    });

    const branchMgr = await registerUser(branchMgrEmail, 'Branch Mgr 6250');
    branchMgrToken = branchMgr.accessToken;
    await prisma.tenantMember.create({
      data: {
        tenantId: tenantAId,
        userId: branchMgr.userId,
        role: TenantRole.MANAGER,
        branchId: branchA1Id,
      },
    });

    const cashier = await registerUser(cashierEmail, 'Cashier 6250');
    cashierToken = cashier.accessToken;
    await prisma.tenantMember.create({
      data: {
        tenantId: tenantAId,
        userId: cashier.userId,
        role: TenantRole.CASHIER,
        branchId: branchA1Id,
      },
    });

    const superAdmin = await registerUser(superAdminEmail, 'Super Admin 6250');
    await prisma.user.update({
      where: { id: superAdmin.userId },
      data: { platformRole: PlatformRole.SUPER_ADMIN },
    });
    const adminLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: superAdminEmail, password: 'Password123!' })
      .expect(200);
    superAdminToken = adminLogin.body.accessToken;

    const outsider = await registerUser(outsiderEmail, 'Outsider 6250');
    outsiderToken = outsider.accessToken;
  });

  afterAll(async () => {
    if (tenantAId) {
      await prisma.tenant.deleteMany({ where: { id: tenantAId } });
    }
    if (tenantBId) {
      await prisma.tenant.deleteMany({ where: { id: tenantBId } });
    }
    await prisma.subscriptionPlan.deleteMany({
      where: { code: `p6250-plan-${ts}` },
    });
    await prisma.user.deleteMany({
      where: {
        email: {
          in: [
            ownerAEmail,
            ownerBEmail,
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

  it('1. OWNER successfully changes branch status (INACTIVE and back to ACTIVE) and DB reflects it', async () => {
    const deactivateRes = await request(app.getHttpServer())
      .patch(`/api/v1/branches/${branchA1Id}`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('X-Tenant-Id', tenantAId)
      .send({ status: BranchStatus.INACTIVE })
      .expect(200);
    expect(deactivateRes.body.status).toBe(BranchStatus.INACTIVE);

    let dbBranch = await prisma.branch.findUniqueOrThrow({
      where: { id: branchA1Id },
    });
    expect(dbBranch.status).toBe(BranchStatus.INACTIVE);

    const reactivateRes = await request(app.getHttpServer())
      .patch(`/api/v1/branches/${branchA1Id}`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('X-Tenant-Id', tenantAId)
      .send({ status: BranchStatus.ACTIVE })
      .expect(200);
    expect(reactivateRes.body.status).toBe(BranchStatus.ACTIVE);

    dbBranch = await prisma.branch.findUniqueOrThrow({
      where: { id: branchA1Id },
    });
    expect(dbBranch.status).toBe(BranchStatus.ACTIVE);
  });

  it('2. SUPER_ADMIN requires valid X-Tenant-Id and can change branch status under matching tenant scope', async () => {
    // Missing X-Tenant-Id -> 400
    await request(app.getHttpServer())
      .patch(`/api/v1/branches/${branchA1Id}`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ status: BranchStatus.INACTIVE })
      .expect(400);

    // Mismatched X-Tenant-Id (Tenant B header for Tenant A branch) -> 404
    await request(app.getHttpServer())
      .patch(`/api/v1/branches/${branchA1Id}`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .set('X-Tenant-Id', tenantBId)
      .send({ status: BranchStatus.INACTIVE })
      .expect(404);

    let dbBranch = await prisma.branch.findUniqueOrThrow({
      where: { id: branchA1Id },
    });
    expect(dbBranch.status).toBe(BranchStatus.ACTIVE);

    // Matching Tenant A header -> 200
    await request(app.getHttpServer())
      .patch(`/api/v1/branches/${branchA1Id}`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .set('X-Tenant-Id', tenantAId)
      .send({ status: BranchStatus.INACTIVE })
      .expect(200);

    dbBranch = await prisma.branch.findUniqueOrThrow({
      where: { id: branchA1Id },
    });
    expect(dbBranch.status).toBe(BranchStatus.INACTIVE);

    // Restore ACTIVE
    await request(app.getHttpServer())
      .patch(`/api/v1/branches/${branchA1Id}`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .set('X-Tenant-Id', tenantAId)
      .send({ status: BranchStatus.ACTIVE })
      .expect(200);

    dbBranch = await prisma.branch.findUniqueOrThrow({
      where: { id: branchA1Id },
    });
    expect(dbBranch.status).toBe(BranchStatus.ACTIVE);
  });

  it('3. Tenant-wide MANAGER receives 403 when changing branch status and DB remains unchanged', async () => {
    for (const status of [BranchStatus.INACTIVE, BranchStatus.ACTIVE]) {
      await request(app.getHttpServer())
        .patch(`/api/v1/branches/${branchA1Id}`)
        .set('Authorization', `Bearer ${tenantMgrToken}`)
        .set('X-Tenant-Id', tenantAId)
        .send({ name: 'Should Not Save', status })
        .expect(403);
    }

    const dbBranch = await prisma.branch.findUniqueOrThrow({
      where: { id: branchA1Id },
    });
    expect(dbBranch.name).toBe('Branch A1');
    expect(dbBranch.status).toBe(BranchStatus.ACTIVE);
  });

  it('4. Branch-locked MANAGER receives 403 when changing own branch status and DB remains unchanged', async () => {
    for (const status of [BranchStatus.INACTIVE, BranchStatus.ACTIVE]) {
      await request(app.getHttpServer())
        .patch(`/api/v1/branches/${branchA1Id}`)
        .set('Authorization', `Bearer ${branchMgrToken}`)
        .set('X-Tenant-Id', tenantAId)
        .send({ name: 'Should Not Save', status })
        .expect(403);
    }

    const dbBranch = await prisma.branch.findUniqueOrThrow({
      where: { id: branchA1Id },
    });
    expect(dbBranch.name).toBe('Branch A1');
    expect(dbBranch.status).toBe(BranchStatus.ACTIVE);
  });

  it('5. Branch-locked MANAGER cannot update another branch (metadata or status) and DB remains unchanged', async () => {
    await request(app.getHttpServer())
      .patch(`/api/v1/branches/${branchA2Id}`)
      .set('Authorization', `Bearer ${branchMgrToken}`)
      .set('X-Tenant-Id', tenantAId)
      .send({ name: 'Cross-Branch Hack' })
      .expect(403);

    await request(app.getHttpServer())
      .patch(`/api/v1/branches/${branchA2Id}`)
      .set('Authorization', `Bearer ${branchMgrToken}`)
      .set('X-Tenant-Id', tenantAId)
      .send({ status: BranchStatus.INACTIVE })
      .expect(403);

    const dbBranch2 = await prisma.branch.findUniqueOrThrow({
      where: { id: branchA2Id },
    });
    expect(dbBranch2.name).toBe('Branch A2');
    expect(dbBranch2.status).toBe(BranchStatus.ACTIVE);
  });

  it('6. Cross-tenant branch mutation, CASHIER, and non-member USER are rejected with DB unchanged', async () => {
    // Owner B with Tenant B header trying to mutate Tenant A branch -> 404
    await request(app.getHttpServer())
      .patch(`/api/v1/branches/${branchA1Id}`)
      .set('Authorization', `Bearer ${ownerBToken}`)
      .set('X-Tenant-Id', tenantBId)
      .send({ status: BranchStatus.INACTIVE })
      .expect(404);

    // Owner B with Tenant A header -> 403
    await request(app.getHttpServer())
      .patch(`/api/v1/branches/${branchA1Id}`)
      .set('Authorization', `Bearer ${ownerBToken}`)
      .set('X-Tenant-Id', tenantAId)
      .send({ status: BranchStatus.INACTIVE })
      .expect(403);

    // Cashier -> 403
    await request(app.getHttpServer())
      .patch(`/api/v1/branches/${branchA1Id}`)
      .set('Authorization', `Bearer ${cashierToken}`)
      .set('X-Tenant-Id', tenantAId)
      .send({ name: 'Cashier Hack' })
      .expect(403);

    // Outsider USER -> 403
    await request(app.getHttpServer())
      .patch(`/api/v1/branches/${branchA1Id}`)
      .set('Authorization', `Bearer ${outsiderToken}`)
      .set('X-Tenant-Id', tenantAId)
      .send({ name: 'Outsider Hack' })
      .expect(403);

    const dbBranch = await prisma.branch.findUniqueOrThrow({
      where: { id: branchA1Id },
    });
    expect(dbBranch.name).toBe('Branch A1');
    expect(dbBranch.status).toBe(BranchStatus.ACTIVE);
  });

  it('7. Permitted non-status metadata updates continue working for tenant-wide and branch-locked MANAGER', async () => {
    // Tenant-wide MANAGER updates Branch A2 metadata
    const tmRes = await request(app.getHttpServer())
      .patch(`/api/v1/branches/${branchA2Id}`)
      .set('Authorization', `Bearer ${tenantMgrToken}`)
      .set('X-Tenant-Id', tenantAId)
      .send({
        name: 'Branch A2 Updated',
        address: 'New Road 2',
        geofenceRadius: 350,
      })
      .expect(200);
    expect(tmRes.body.name).toBe('Branch A2 Updated');
    expect(tmRes.body.geofenceRadius).toBe(350);

    const dbBranch2 = await prisma.branch.findUniqueOrThrow({
      where: { id: branchA2Id },
    });
    expect(dbBranch2.name).toBe('Branch A2 Updated');
    expect(dbBranch2.address).toBe('New Road 2');
    expect(dbBranch2.geofenceRadius).toBe(350);
    expect(dbBranch2.status).toBe(BranchStatus.ACTIVE);

    // Branch-locked MANAGER updates own Branch A1 metadata
    const bmRes = await request(app.getHttpServer())
      .patch(`/api/v1/branches/${branchA1Id}`)
      .set('Authorization', `Bearer ${branchMgrToken}`)
      .set('X-Tenant-Id', tenantAId)
      .send({
        name: 'Branch A1 Updated',
        address: 'New Road 1',
        geofenceRadius: 250,
      })
      .expect(200);
    expect(bmRes.body.name).toBe('Branch A1 Updated');

    const dbBranch1 = await prisma.branch.findUniqueOrThrow({
      where: { id: branchA1Id },
    });
    expect(dbBranch1.name).toBe('Branch A1 Updated');
    expect(dbBranch1.address).toBe('New Road 1');
    expect(dbBranch1.geofenceRadius).toBe(250);
    expect(dbBranch1.status).toBe(BranchStatus.ACTIVE);
  });
});
