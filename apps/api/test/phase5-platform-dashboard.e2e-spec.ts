import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import {
  BranchStatus,
  CafeStatus,
  LoyaltyProgramStatus,
  LoyaltyProgramType,
  PlatformRole,
  RewardType,
  TenantRole,
  TenantStatus,
} from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/database/prisma.service';

describe('Phase 5: Platform Admin & Cafe Dashboard APIs (E2E)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const createdUserIds: string[] = [];
  const createdTenantIds: string[] = [];

  const uniqueSuffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const password = 'Password123!';

  let superAdminToken: string;
  let superAdminId: string;

  let ownerAToken: string;
  let ownerAId: string;
  let tenantAId: string;
  let cafeAId: string;
  let branchA1Id: string;
  let branchA2Id: string;
  let programAId: string;
  let rewardAId: string;

  let branchMgrA1Token: string;
  let branchMgrA1Id: string;
  let tenantWideMgrAToken: string;
  let tenantWideMgrAId: string;
  let cashierA1Token: string;
  let cashierA1Id: string;
  let cashierA2Token: string;
  let cashierA2Id: string;
  let customerAToken: string;
  let customerAId: string;
  let customerAMembershipId: string;

  let ownerBToken: string;
  let ownerBId: string;
  let tenantBId: string;
  let cafeBId: string;
  let branchB1Id: string;

  async function createUserAndLogin(opts: {
    fullName: string;
    email: string;
    platformRole?: PlatformRole;
  }): Promise<{ id: string; token: string }> {
    const hash = await bcrypt.hash(password, 10);
    const user = await prisma.user.create({
      data: {
        fullName: opts.fullName,
        email: opts.email,
        passwordHash: hash,
        platformRole: opts.platformRole ?? PlatformRole.USER,
      },
    });
    createdUserIds.push(user.id);

    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: opts.email, password })
      .expect(200);

    return { id: user.id, token: res.body.accessToken };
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

    // Ensure pro plan exists for multi-branch / multi-staff fixture
    const proPlan = await prisma.subscriptionPlan.upsert({
      where: { code: 'pro' },
      update: { maxBranches: 50, maxStaff: 200 },
      create: {
        code: 'pro',
        name: 'Pro',
        maxBranches: 50,
        maxStaff: 200,
        geofencingEnabled: true,
        campaignsEnabled: true,
      },
    });

    // 1. Create users
    const admin = await createUserAndLogin({
      fullName: 'Phase5 Super Admin',
      email: `p5-admin-${uniqueSuffix}@test.app`,
      platformRole: PlatformRole.SUPER_ADMIN,
    });
    superAdminId = admin.id;
    superAdminToken = admin.token;

    const ownerA = await createUserAndLogin({
      fullName: 'Owner Alpha',
      email: `p5-owner-a-${uniqueSuffix}@test.app`,
    });
    ownerAId = ownerA.id;
    ownerAToken = ownerA.token;

    const branchMgrA1 = await createUserAndLogin({
      fullName: 'Branch Manager A1',
      email: `p5-bmgr-a1-${uniqueSuffix}@test.app`,
    });
    branchMgrA1Id = branchMgrA1.id;
    branchMgrA1Token = branchMgrA1.token;

    const tenantMgrA = await createUserAndLogin({
      fullName: 'Tenant Manager A',
      email: `p5-tmgr-a-${uniqueSuffix}@test.app`,
    });
    tenantWideMgrAId = tenantMgrA.id;
    tenantWideMgrAToken = tenantMgrA.token;

    const cashierA1 = await createUserAndLogin({
      fullName: 'Cashier A1',
      email: `p5-cashier-a1-${uniqueSuffix}@test.app`,
    });
    cashierA1Id = cashierA1.id;
    cashierA1Token = cashierA1.token;

    const cashierA2 = await createUserAndLogin({
      fullName: 'Cashier A2',
      email: `p5-cashier-a2-${uniqueSuffix}@test.app`,
    });
    cashierA2Id = cashierA2.id;
    cashierA2Token = cashierA2.token;

    const customerA = await createUserAndLogin({
      fullName: 'Customer Alpha',
      email: `p5-customer-a-${uniqueSuffix}@test.app`,
    });
    customerAId = customerA.id;
    customerAToken = customerA.token;

    const ownerB = await createUserAndLogin({
      fullName: 'Owner Beta',
      email: `p5-owner-b-${uniqueSuffix}@test.app`,
    });
    ownerBId = ownerB.id;
    ownerBToken = ownerB.token;

    // 2. Create Tenant A with 1 cafe and 2 branches
    const tenantA = await prisma.tenant.create({
      data: {
        name: `Alpha Coffee ${uniqueSuffix}`,
        slug: `alpha-coffee-${uniqueSuffix}`,
        subscriptionPlanId: proPlan.id,
      },
    });
    tenantAId = tenantA.id;
    createdTenantIds.push(tenantAId);

    const cafeA = await prisma.cafe.create({
      data: { tenantId: tenantAId, name: `Alpha Cafe ${uniqueSuffix}` },
    });
    cafeAId = cafeA.id;

    await prisma.loyaltyRule.create({
      data: { tenantId: tenantAId, cafeId: cafeAId, amountPerPoint: 10, minRedeemPoints: 10 },
    });

    const branchA1 = await prisma.branch.create({
      data: { tenantId: tenantAId, cafeId: cafeAId, name: 'Alpha Branch 1', address: 'Maadi St 1' },
    });
    branchA1Id = branchA1.id;

    const branchA2 = await prisma.branch.create({
      data: { tenantId: tenantAId, cafeId: cafeAId, name: 'Alpha Branch 2', address: 'Zamalek St 2' },
    });
    branchA2Id = branchA2.id;

    await prisma.tenantMember.createMany({
      data: [
        { tenantId: tenantAId, userId: ownerAId, role: TenantRole.OWNER },
        { tenantId: tenantAId, userId: tenantWideMgrAId, role: TenantRole.MANAGER, branchId: null },
        { tenantId: tenantAId, userId: branchMgrA1Id, role: TenantRole.MANAGER, branchId: branchA1Id },
        { tenantId: tenantAId, userId: cashierA1Id, role: TenantRole.CASHIER, branchId: branchA1Id },
        { tenantId: tenantAId, userId: cashierA2Id, role: TenantRole.CASHIER, branchId: branchA2Id },
      ],
    });

    // Active loyalty program & reward for Cafe A
    const programA = await prisma.loyaltyProgram.create({
      data: {
        tenantId: tenantAId,
        cafeId: cafeAId,
        name: 'Alpha Points Program',
        type: LoyaltyProgramType.POINTS_BASED,
        status: LoyaltyProgramStatus.ACTIVE,
        configuration: {
          amountPerPoint: 10,
          pointsPerUnit: 1,
          minRedeemPoints: 10,
          roundingPolicy: 'FLOOR',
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
        pointsRequired: 10,
      },
    });
    rewardAId = rewardA.id;

    // Customer joins Cafe A via Branch 1
    const joinRes = await request(app.getHttpServer())
      .post('/api/v1/memberships/join')
      .set('Authorization', `Bearer ${customerAToken}`)
      .send({ cafeId: cafeAId, branchId: branchA1Id })
      .expect(201);
    customerAMembershipId = joinRes.body.id;

    // Record real purchases via Purchases API (preserves Phase 4.8 accounting ledger!)
    // Branch 1: 200 EGP -> 20 pts
    const p1 = await request(app.getHttpServer())
      .post('/api/v1/purchases')
      .set('Authorization', `Bearer ${cashierA1Token}`)
      .set('X-Tenant-Id', tenantAId)
      .send({
        branchId: branchA1Id,
        customerId: customerAId,
        grossAmount: '200.00',
        idempotencyKey: `p5-p1-${uniqueSuffix}`,
      })
      .expect(201);

    // Branch 1: 100 EGP -> 10 pts, then refunded by owner
    const p2 = await request(app.getHttpServer())
      .post('/api/v1/purchases')
      .set('Authorization', `Bearer ${cashierA1Token}`)
      .set('X-Tenant-Id', tenantAId)
      .send({
        branchId: branchA1Id,
        customerId: customerAId,
        grossAmount: '100.00',
        idempotencyKey: `p5-p2-${uniqueSuffix}`,
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/purchases/${p2.body.purchase.id}/refund`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .set('X-Tenant-Id', tenantAId)
      .send({
        reason: 'Customer changed order',
        idempotencyKey: `p5-ref-${uniqueSuffix}`,
      })
      .expect(200);

    // Branch 2: 150 EGP -> 15 pts
    await request(app.getHttpServer())
      .post('/api/v1/purchases')
      .set('Authorization', `Bearer ${cashierA2Token}`)
      .set('X-Tenant-Id', tenantAId)
      .send({
        branchId: branchA2Id,
        customerId: customerAId,
        grossAmount: '150.00',
        idempotencyKey: `p5-p3-${uniqueSuffix}`,
      })
      .expect(201);

    // Redeem 10 pts reward at Branch 1
    await request(app.getHttpServer())
      .post('/api/v1/rewards/redeem')
      .set('Authorization', `Bearer ${cashierA1Token}`)
      .set('X-Tenant-Id', tenantAId)
      .send({
        rewardId: rewardAId,
        customerId: customerAId,
        branchId: branchA1Id,
        idempotencyKey: `p5-red-${uniqueSuffix}`,
      })
      .expect(201);

    expect(p1.body.purchase.pointsEarned).toBe(20);

    // 3. Create Tenant B (isolation target)
    const tenantB = await prisma.tenant.create({
      data: {
        name: `Beta Roasters ${uniqueSuffix}`,
        slug: `beta-roasters-${uniqueSuffix}`,
        subscriptionPlanId: proPlan.id,
      },
    });
    tenantBId = tenantB.id;
    createdTenantIds.push(tenantBId);

    const cafeB = await prisma.cafe.create({
      data: { tenantId: tenantBId, name: `Beta Cafe ${uniqueSuffix}` },
    });
    cafeBId = cafeB.id;

    const branchB1 = await prisma.branch.create({
      data: { tenantId: tenantBId, cafeId: cafeBId, name: 'Beta Branch 1' },
    });
    branchB1Id = branchB1.id;

    await prisma.tenantMember.create({
      data: { tenantId: tenantBId, userId: ownerBId, role: TenantRole.OWNER },
    });
  });

  afterAll(async () => {
    try {
      if (prisma && createdTenantIds.length > 0) {
        await prisma.auditLog.deleteMany({
          where: { tenantId: { in: createdTenantIds } },
        });
        await prisma.tenant.deleteMany({
          where: { id: { in: createdTenantIds } },
        });
      }
      if (prisma && createdUserIds.length > 0) {
        await prisma.auditLog.deleteMany({
          where: { actorId: { in: createdUserIds } },
        });
        await prisma.user.deleteMany({
          where: { id: { in: createdUserIds } },
        });
      }
    } finally {
      if (app) {
        await app.close();
      }
    }
  });

  // ==========================================================================
  // 1-4 & 11-12: Platform Admin & Privilege Escalation Tests
  // ==========================================================================

  describe('Platform Admin Endpoints & Privilege Boundaries', () => {
    it('11. blocks Owner, Manager, Cashier, and Customer from Platform Admin routes (403)', async () => {
      for (const token of [
        ownerAToken,
        branchMgrA1Token,
        cashierA1Token,
        customerAToken,
      ]) {
        await request(app.getHttpServer())
          .get('/api/v1/platform-admin/tenants')
          .set('Authorization', `Bearer ${token}`)
          .expect(403);

        await request(app.getHttpServer())
          .get('/api/v1/platform-admin/audit-logs')
          .set('Authorization', `Bearer ${token}`)
          .expect(403);
      }
    });

    it('1. Platform Admin lists, searches, filters, and inspects tenant details', async () => {
      const listRes = await request(app.getHttpServer())
        .get('/api/v1/platform-admin/tenants')
        .query({ search: `Alpha Coffee ${uniqueSuffix}`, status: TenantStatus.ACTIVE, page: 1, limit: 10 })
        .set('Authorization', `Bearer ${superAdminToken}`)
        .expect(200);

      expect(listRes.body.data).toHaveLength(1);
      expect(listRes.body.data[0].id).toBe(tenantAId);
      expect(listRes.body.data[0].counts.cafes).toBe(1);
      expect(listRes.body.data[0].counts.branches).toBe(2);

      const detailRes = await request(app.getHttpServer())
        .get(`/api/v1/platform-admin/tenants/${tenantAId}`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .expect(200);

      expect(detailRes.body.id).toBe(tenantAId);
      expect(detailRes.body.owners.length).toBe(1);
      expect(detailRes.body.statistics.totalPurchases).toBe(2);
      expect(detailRes.body.statistics.totalRefunds).toBe(1);
      expect(detailRes.body.statistics.totalRevenue).toBe('350.00');
    });

    it('2. Platform Admin suspends a tenant (blocking tenant access while preserving accounting data) and reactivates it', async () => {
      const suspendRes = await request(app.getHttpServer())
        .patch(`/api/v1/platform-admin/tenants/${tenantBId}/status`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ status: TenantStatus.SUSPENDED, reason: 'Overdue invoice' })
        .expect(200);

      expect(suspendRes.body.status).toBe(TenantStatus.SUSPENDED);

      // Suspended tenant owner is blocked from dashboard & operational endpoints
      await request(app.getHttpServer())
        .get('/api/v1/dashboard/overview')
        .set('Authorization', `Bearer ${ownerBToken}`)
        .set('X-Tenant-Id', tenantBId)
        .expect(403);

      // Tenant data is intact and still inspectable by Platform Admin
      const detailWhileSuspended = await request(app.getHttpServer())
        .get(`/api/v1/platform-admin/tenants/${tenantBId}`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .expect(200);
      expect(detailWhileSuspended.body.status).toBe(TenantStatus.SUSPENDED);
      expect(detailWhileSuspended.body.cafes).toHaveLength(1);

      // Reactivate tenant
      const reactivateRes = await request(app.getHttpServer())
        .patch(`/api/v1/platform-admin/tenants/${tenantBId}/status`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ status: TenantStatus.ACTIVE, reason: 'Invoice paid' })
        .expect(200);
      expect(reactivateRes.body.status).toBe(TenantStatus.ACTIVE);

      // Owner B can access dashboard again
      await request(app.getHttpServer())
        .get('/api/v1/dashboard/overview')
        .set('Authorization', `Bearer ${ownerBToken}`)
        .set('X-Tenant-Id', tenantBId)
        .expect(200);
    });

    it('3. Platform Admin lists/searches cafes, views details, and suspends/reactivates a cafe', async () => {
      const listRes = await request(app.getHttpServer())
        .get('/api/v1/platform-admin/cafes')
        .query({ search: `Alpha Cafe ${uniqueSuffix}`, tenantId: tenantAId })
        .set('Authorization', `Bearer ${superAdminToken}`)
        .expect(200);

      expect(listRes.body.data).toHaveLength(1);
      expect(listRes.body.data[0].id).toBe(cafeAId);
      expect(listRes.body.data[0].loyaltyProgramStatus.hasActiveProgram).toBe(true);

      const detailRes = await request(app.getHttpServer())
        .get(`/api/v1/platform-admin/cafes/${cafeAId}`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .expect(200);
      expect(detailRes.body.statistics.totalPurchases).toBe(2);
      expect(detailRes.body.statistics.totalPointsIssued).toBe(45);
      expect(detailRes.body.statistics.totalPointsRedeemed).toBe(10);

      // Suspend & reactivate Cafe B
      await request(app.getHttpServer())
        .patch(`/api/v1/platform-admin/cafes/${cafeBId}/status`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ status: CafeStatus.SUSPENDED, reason: 'Audit hold' })
        .expect(200);

      await request(app.getHttpServer())
        .patch(`/api/v1/platform-admin/cafes/${cafeBId}/status`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ status: CafeStatus.ACTIVE, reason: 'Audit cleared' })
        .expect(200);
    });

    it('4. Platform Admin lists branches, views branch details with staff, and prevents tenant/cafe reassignment', async () => {
      const listRes = await request(app.getHttpServer())
        .get('/api/v1/platform-admin/branches')
        .query({ tenantId: tenantAId, cafeId: cafeAId })
        .set('Authorization', `Bearer ${superAdminToken}`)
        .expect(200);
      expect(listRes.body.data).toHaveLength(2);

      const detailRes = await request(app.getHttpServer())
        .get(`/api/v1/platform-admin/branches/${branchA1Id}`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .expect(200);

      expect(detailRes.body.id).toBe(branchA1Id);
      expect(detailRes.body.assignedStaff.managers).toHaveLength(1);
      expect(detailRes.body.assignedStaff.cashiers).toHaveLength(1);
      expect(detailRes.body.statistics.totalPurchases).toBe(1);
      expect(detailRes.body.statistics.totalRefunds).toBe(1);
      expect(detailRes.body.statistics.totalRedemptions).toBe(1);

      // Attempting to inject tenantId or cafeId into branch status update is rejected (400)
      await request(app.getHttpServer())
        .patch(`/api/v1/platform-admin/branches/${branchB1Id}/status`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ status: BranchStatus.INACTIVE, tenantId: tenantAId, cafeId: cafeAId })
        .expect(400);

      // Valid deactivation + reactivation
      await request(app.getHttpServer())
        .patch(`/api/v1/platform-admin/branches/${branchB1Id}/status`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ status: BranchStatus.INACTIVE, reason: 'Maintenance' })
        .expect(200);

      await request(app.getHttpServer())
        .patch(`/api/v1/platform-admin/branches/${branchB1Id}/status`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ status: BranchStatus.ACTIVE })
        .expect(200);
    });

    it('12. Audit logs record sensitive admin operations with actorRole and status', async () => {
      const auditRes = await request(app.getHttpServer())
        .get('/api/v1/platform-admin/audit-logs')
        .query({ tenantId: tenantBId, action: 'PLATFORM_TENANT_SUSPENDED' })
        .set('Authorization', `Bearer ${superAdminToken}`)
        .expect(200);

      expect(auditRes.body.data.length).toBeGreaterThanOrEqual(1);
      const entry = auditRes.body.data[0];
      expect(entry.actorId).toBe(superAdminId);
      expect(entry.actorRole).toBe(PlatformRole.SUPER_ADMIN);
      expect(entry.status).toBe('SUCCESS');
      expect(entry.entityType).toBe('Tenant');
      expect(entry.entityId).toBe(tenantBId);
    });
  });

  // ==========================================================================
  // 5-7: Cafe Owner Dashboard & Adversarial Cross-Tenant Isolation
  // ==========================================================================

  describe('Cafe Owner Dashboard & Cross-Tenant Isolation', () => {
    it('5. Cafe Owner views overview dashboard with accurate authoritative ledger metrics', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/dashboard/overview')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(200);

      expect(res.body.metrics.totalCafes).toBe(1);
      expect(res.body.metrics.totalBranches).toBe(2);
      expect(res.body.metrics.totalCustomers).toBe(1);
      expect(res.body.metrics.activeLoyaltyPrograms).toBe(1);
      expect(res.body.metrics.totalActiveRewards).toBe(1);
      expect(res.body.metrics.totalPurchases).toBe(2);
      expect(res.body.metrics.totalRevenue).toBe('350.00');
      expect(res.body.metrics.totalRefunds).toBe(1);
      expect(res.body.metrics.totalRefundedAmount).toBe('100.00');
      // Authoritative ledger sums: 20 + 10 + 15 = 45 earned; 10 redeemed
      expect(res.body.metrics.totalPointsIssued).toBe(45);
      expect(res.body.metrics.totalPointsRedeemed).toBe(10);
    });

    it('6. Cafe Owner views analytics, branch comparison, branch detail, and tenant activity', async () => {
      const analyticsRes = await request(app.getHttpServer())
        .get('/api/v1/dashboard/analytics')
        .query({ period: 'daily', timezone: 'Africa/Cairo' })
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(200);

      expect(analyticsRes.body.range.timezone).toBe('Africa/Cairo');
      expect(analyticsRes.body.summary.completedPurchases).toBe(2);
      expect(analyticsRes.body.summary.refundedPurchases).toBe(1);
      expect(analyticsRes.body.summary.totalRevenue).toBe('350.00');
      expect(analyticsRes.body.summary.pointsEarned).toBe(45);
      expect(analyticsRes.body.summary.pointsRedeemed).toBe(10);
      expect(analyticsRes.body.summary.rewardRedemptions).toBe(1);
      expect(analyticsRes.body.branchPerformance).toHaveLength(2);
      expect(analyticsRes.body.loyaltyProgramPerformance).toHaveLength(1);

      const branchesRes = await request(app.getHttpServer())
        .get('/api/v1/dashboard/branches')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(200);
      expect(branchesRes.body.data).toHaveLength(2);

      const branchDetailRes = await request(app.getHttpServer())
        .get(`/api/v1/dashboard/branches/${branchA1Id}`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(200);
      expect(branchDetailRes.body.statistics.totalPurchases).toBe(1);
      expect(branchDetailRes.body.statistics.totalRevenue).toBe('200.00');

      const activityRes = await request(app.getHttpServer())
        .get('/api/v1/dashboard/activity')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(200);
      expect(Array.isArray(activityRes.body.data)).toBe(true);
      // Must never contain Tenant B audit events
      const foreignLogs = activityRes.body.data.filter(
        (l: any) => l.entityId === tenantBId || l.entityId === cafeBId,
      );
      expect(foreignLogs).toHaveLength(0);
    });

    it('7. Adversarial: Cafe Owner A cannot access Tenant B or substitute Tenant B cafeId/branchId', async () => {
      // Direct X-Tenant-Id substitution -> 403
      await request(app.getHttpServer())
        .get('/api/v1/dashboard/overview')
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('X-Tenant-Id', tenantBId)
        .expect(403);

      // Substituting Tenant B's cafeId under Tenant A's header -> 404
      await request(app.getHttpServer())
        .get('/api/v1/dashboard/overview')
        .query({ cafeId: cafeBId })
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(404);

      // Substituting Tenant B's branchId into analytics -> 404
      await request(app.getHttpServer())
        .get('/api/v1/dashboard/analytics')
        .query({ branchId: branchB1Id })
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(404);

      // Substituting Tenant B's branchId into branch detail -> 404
      await request(app.getHttpServer())
        .get(`/api/v1/dashboard/branches/${branchB1Id}`)
        .set('Authorization', `Bearer ${ownerAToken}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(404);
    });
  });

  // ==========================================================================
  // 8-10: Manager Branch Isolation & Cashier Boundaries
  // ==========================================================================

  describe('Manager Branch Isolation & Cashier Boundaries', () => {
    it('8. Branch Manager views assigned branch dashboard, analytics, and activity only', async () => {
      const dashRes = await request(app.getHttpServer())
        .get('/api/v1/manager/dashboard')
        .set('Authorization', `Bearer ${branchMgrA1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(200);

      expect(dashRes.body.scope.branchId).toBe(branchA1Id);
      expect(dashRes.body.scope.isBranchLocked).toBe(true);
      // Only Branch 1's completed purchase (200 EGP), NOT Branch 2's (150 EGP)
      expect(dashRes.body.statistics.totalPurchases).toBe(1);
      expect(dashRes.body.statistics.totalRevenue).toBe('200.00');
      expect(dashRes.body.statistics.totalRefunds).toBe(1);
      expect(dashRes.body.statistics.totalRedemptions).toBe(1);

      const analyticsRes = await request(app.getHttpServer())
        .get('/api/v1/manager/analytics')
        .query({ period: 'daily' })
        .set('Authorization', `Bearer ${branchMgrA1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(200);
      expect(analyticsRes.body.summary.totalRevenue).toBe('200.00');

      const activityRes = await request(app.getHttpServer())
        .get('/api/v1/manager/activity')
        .set('Authorization', `Bearer ${branchMgrA1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(200);
      expect(
        activityRes.body.data.every((item: any) => item.branchId === branchA1Id),
      ).toBe(true);
    });

    it('9. Adversarial: Branch Manager cannot access unassigned sibling branch, foreign branch, or owner-only dashboard', async () => {
      // Sibling branch A2 -> 403
      await request(app.getHttpServer())
        .get('/api/v1/manager/dashboard')
        .query({ branchId: branchA2Id })
        .set('Authorization', `Bearer ${branchMgrA1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(403);

      await request(app.getHttpServer())
        .get('/api/v1/manager/analytics')
        .query({ branchId: branchA2Id })
        .set('Authorization', `Bearer ${branchMgrA1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(403);

      // Foreign Tenant B branch -> 403
      await request(app.getHttpServer())
        .get('/api/v1/manager/activity')
        .query({ branchId: branchB1Id })
        .set('Authorization', `Bearer ${branchMgrA1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(403);

      // Owner-only dashboard -> 403 for both branch manager and tenant-wide manager
      await request(app.getHttpServer())
        .get('/api/v1/dashboard/overview')
        .set('Authorization', `Bearer ${branchMgrA1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(403);

      await request(app.getHttpServer())
        .get('/api/v1/dashboard/analytics')
        .set('Authorization', `Bearer ${tenantWideMgrAToken}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(403);
    });

    it('10. Cashier cannot access owner-only or manager dashboard/analytics routes (403)', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/dashboard/overview')
        .set('Authorization', `Bearer ${cashierA1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(403);

      await request(app.getHttpServer())
        .get('/api/v1/dashboard/analytics')
        .set('Authorization', `Bearer ${cashierA1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(403);

      await request(app.getHttpServer())
        .get('/api/v1/manager/dashboard')
        .set('Authorization', `Bearer ${cashierA1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(403);

      await request(app.getHttpServer())
        .get('/api/v1/manager/analytics')
        .set('Authorization', `Bearer ${cashierA1Token}`)
        .set('X-Tenant-Id', tenantAId)
        .expect(403);
    });
  });
});
