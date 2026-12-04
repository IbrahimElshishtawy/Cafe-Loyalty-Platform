import { ConflictException, NotFoundException } from '@nestjs/common';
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
        update: jest.fn(),
      },
      branch: {
        findFirst: jest.fn(),
        update: jest.fn(),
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

  it('rejects duplicate slug when creating a tenant', async () => {
    prisma.tenant.findUnique.mockResolvedValue({ id: 'existing' });
    await expect(
      service.createTenant({ name: 'Dup', slug: 'dup-slug' }, adminActor),
    ).rejects.toThrow(ConflictException);
  });

  it('throws NotFoundException when updating status of missing cafe or branch', async () => {
    prisma.cafe.findFirst.mockResolvedValue(null);
    await expect(
      service.updateCafeStatus(
        'missing-cafe',
        { status: CafeStatus.SUSPENDED },
        adminActor,
      ),
    ).rejects.toThrow(NotFoundException);

    prisma.branch.findFirst.mockResolvedValue(null);
    await expect(
      service.updateBranchStatus(
        'missing-branch',
        { status: BranchStatus.INACTIVE },
        adminActor,
      ),
    ).rejects.toThrow(NotFoundException);
  });
});
