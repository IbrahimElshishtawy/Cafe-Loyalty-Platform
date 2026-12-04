import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import {
  BranchStatus,
  CafeStatus,
  PlatformRole,
  TenantStatus,
} from '@prisma/client';
import { PlatformAdminService } from './platform-admin.service';

describe('PlatformAdminService', () => {
  const adminActor = {
    id: 'admin-1',
    fullName: 'Super Admin',
    email: 'admin@test.app',
    phone: null,
    platformRole: PlatformRole.SUPER_ADMIN,
  };

  let prisma: any;
  let auditService: { log: jest.Mock; logInTx: jest.Mock };
  let service: PlatformAdminService;

  beforeEach(() => {
    auditService = { log: jest.fn(), logInTx: jest.fn() };
    prisma = {
      tenant: {
        findMany: jest.fn(),
        count: jest.fn(),
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
      },
      cafe: {
        findFirst: jest.fn(),
        findMany: jest.fn(),
        update: jest.fn(),
      },
      branch: {
        findFirst: jest.fn(),
        findMany: jest.fn(),
        update: jest.fn(),
      },
      purchase: {
        aggregate: jest.fn(),
      },
      reward: {
        count: jest.fn(),
      },
      membership: {
        count: jest.fn(),
      },
      tenantMember: {
        count: jest.fn(),
      },
      $transaction: jest.fn((cb: any) => cb(prisma)),
    };
    service = new PlatformAdminService(prisma, auditService as any);
  });

  it('suspends a tenant atomically and writes an audit log without deleting data', async () => {
    prisma.tenant.findFirst.mockResolvedValue({
      id: 't-1',
      name: 'Roast A',
      slug: 'roast-a',
      status: TenantStatus.ACTIVE,
    });
    prisma.tenant.update.mockResolvedValue({
      id: 't-1',
      name: 'Roast A',
      slug: 'roast-a',
      status: TenantStatus.SUSPENDED,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const result = await service.updateTenantStatus(
      't-1',
      { status: TenantStatus.SUSPENDED, reason: 'Billing issue' },
      adminActor,
      '127.0.0.1',
    );

    expect(result.status).toBe(TenantStatus.SUSPENDED);
    expect(auditService.logInTx).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({
        tenantId: 't-1',
        actorId: 'admin-1',
        actorRole: PlatformRole.SUPER_ADMIN,
        action: 'PLATFORM_TENANT_SUSPENDED',
        entityType: 'Tenant',
        entityId: 't-1',
      }),
    );
  });

  it('rejects duplicate slug when creating a tenant and logs FAILURE audit entry', async () => {
    prisma.tenant.findUnique.mockResolvedValue({ id: 'existing' });
    await expect(
      service.createTenant({ name: 'Dup', slug: 'dup-slug' }, adminActor, '127.0.0.1'),
    ).rejects.toThrow(ConflictException);

    expect(auditService.log).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: 'admin-1',
        actorRole: PlatformRole.SUPER_ADMIN,
        action: 'PLATFORM_TENANT_CREATED',
        entityType: 'Tenant',
        status: 'FAILURE',
        metadata: expect.objectContaining({
          failureReason: 'TENANT_SLUG_CONFLICT',
          slug: 'dup-slug',
        }),
      }),
    );
    expect(auditService.logInTx).not.toHaveBeenCalled();
  });

  it('throws NotFoundException and logs FAILURE audit entries when updating missing cafe or branch', async () => {
    prisma.cafe.findFirst.mockResolvedValue(null);
    await expect(
      service.updateCafeStatus(
        'missing-cafe',
        { status: CafeStatus.SUSPENDED },
        adminActor,
      ),
    ).rejects.toThrow(NotFoundException);

    expect(auditService.log).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: 'admin-1',
        action: 'PLATFORM_CAFE_SUSPENDED',
        entityType: 'Cafe',
        entityId: 'missing-cafe',
        status: 'FAILURE',
      }),
    );

    prisma.branch.findFirst.mockResolvedValue(null);
    await expect(
      service.updateBranchStatus(
        'missing-branch',
        { status: BranchStatus.INACTIVE },
        adminActor,
      ),
    ).rejects.toThrow(NotFoundException);

    expect(auditService.log).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: 'admin-1',
        action: 'PLATFORM_BRANCH_DEACTIVATED',
        entityType: 'Branch',
        entityId: 'missing-branch',
        status: 'FAILURE',
      }),
    );
  });

  it('bounds getTenantDetails cafes/branches with pagination and rejects invalid limits (A5-004)', async () => {
    await expect(
      service.getTenantDetails('t-1', { cafesLimit: 51 }),
    ).rejects.toThrow(BadRequestException);

    prisma.tenant.findFirst.mockResolvedValue({
      id: 't-1',
      name: 'Enterprise Tenant',
      slug: 'enterprise-tenant',
      status: TenantStatus.ACTIVE,
      createdAt: new Date(),
      updatedAt: new Date(),
      subscriptionPlan: null,
      members: [],
      _count: { cafes: 35, branches: 60 },
    });
    prisma.cafe.findMany.mockResolvedValue([
      {
        id: 'c-1',
        name: 'Cafe 1',
        status: CafeStatus.ACTIVE,
        createdAt: new Date(),
        _count: { branches: 2, memberships: 10 },
      },
    ]);
    prisma.branch.findMany.mockResolvedValue([
      {
        id: 'b-1',
        cafeId: 'c-1',
        name: 'Branch 1',
        address: null,
        status: BranchStatus.ACTIVE,
        createdAt: new Date(),
      },
    ]);
    prisma.purchase.aggregate.mockResolvedValue({
      _count: { _all: 0 },
      _sum: { amount: null },
    });
    prisma.reward.count.mockResolvedValue(0);
    prisma.membership.count.mockResolvedValue(10);
    prisma.tenantMember.count.mockResolvedValue(3);

    const details = await service.getTenantDetails('t-1', {
      cafesPage: 2,
      cafesLimit: 10,
      branchesPage: 3,
      branchesLimit: 15,
    });

    expect(prisma.cafe.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 10, take: 10 }),
    );
    expect(prisma.branch.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 30, take: 15 }),
    );
    expect(details.cafesMeta).toEqual({
      total: 35,
      page: 2,
      limit: 10,
      totalPages: 4,
    });
    expect(details.branchesMeta).toEqual({
      total: 60,
      page: 3,
      limit: 15,
      totalPages: 4,
    });
    expect(details.statistics.totalCafes).toBe(35);
    expect(details.statistics.totalBranches).toBe(60);
  });
});
