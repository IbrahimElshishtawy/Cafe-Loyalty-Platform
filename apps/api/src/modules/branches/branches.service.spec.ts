import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { BranchStatus, CafeStatus, PlatformRole, TenantRole } from '@prisma/client';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { StaffAuthorizationService } from '../../common/services/staff-authorization.service';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { QrService } from '../qr/qr.service';
import { BranchesService } from './branches.service';

interface MockBranchRecord {
  id: string;
  tenantId: string;
  cafeId: string;
  name: string;
  address: string | null;
  geofenceRadius: number;
  status: BranchStatus;
  cafe: {
    id: string;
    status: CafeStatus;
    deletedAt: Date | null;
  };
}

describe('BranchesService — Phase 6.2.5.0 Branch Status Authorization', () => {
  const tenantId = '11111111-1111-4111-8111-111111111111';
  const cafeId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const branch1Id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const branch2Id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

  const ownerActor: AuthenticatedUser = {
    id: 'u-owner',
    fullName: 'Owner User',
    email: 'owner@test.app',
    phone: null,
    platformRole: PlatformRole.USER,
  };
  const managerActor: AuthenticatedUser = {
    id: 'u-mgr',
    fullName: 'Manager User',
    email: 'mgr@test.app',
    phone: null,
    platformRole: PlatformRole.USER,
  };
  const superAdminActor: AuthenticatedUser = {
    id: 'u-admin',
    fullName: 'Super Admin',
    email: 'admin@test.app',
    phone: null,
    platformRole: PlatformRole.SUPER_ADMIN,
  };

  let findFirstMock: jest.Mock<Promise<MockBranchRecord | null>, [{ where: { id: string; tenantId: string; deletedAt: null } }]>;
  let updateMock: jest.Mock<Promise<MockBranchRecord>, [{ where: { id: string }; data: Partial<MockBranchRecord> }]>;
  let auditLogMock: jest.Mock<Promise<void>, [unknown]>;
  let service: BranchesService;

  beforeEach(() => {
    const baseBranch: MockBranchRecord = {
      id: branch1Id,
      tenantId,
      cafeId,
      name: 'Main Branch',
      address: '123 Coffee St',
      geofenceRadius: 200,
      status: BranchStatus.ACTIVE,
      cafe: {
        id: cafeId,
        status: CafeStatus.ACTIVE,
        deletedAt: null,
      },
    };

    findFirstMock = jest.fn(async ({ where }) => {
      if (where.tenantId !== tenantId) return null;
      if (where.id === branch1Id) return baseBranch;
      if (where.id === branch2Id) {
        return { ...baseBranch, id: branch2Id, name: 'Second Branch' };
      }
      return null;
    });

    updateMock = jest.fn(async ({ where, data }) => ({
      ...baseBranch,
      id: where.id,
      ...data,
    }));

    auditLogMock = jest.fn<Promise<void>, [unknown]>(async () => undefined);

    const prismaMock = {
      branch: {
        findFirst: findFirstMock,
        update: updateMock,
      },
    } as unknown as PrismaService;

    const qrMock = {} as unknown as QrService;
    const auditMock = { log: auditLogMock } as unknown as AuditService;
    const staffAuth = new StaffAuthorizationService(prismaMock);

    service = new BranchesService(prismaMock, staffAuth, qrMock, auditMock);
  });

  it.each([BranchStatus.INACTIVE, BranchStatus.ACTIVE])(
    'forbids tenant-wide MANAGER from changing branch status to %s without DB write',
    async (status) => {
      await expect(
        service.update(
          tenantId,
          managerActor,
          TenantRole.MANAGER,
          null,
          branch1Id,
          { status },
        ),
      ).rejects.toThrow(ForbiddenException);

      expect(updateMock).not.toHaveBeenCalled();
      expect(auditLogMock).not.toHaveBeenCalled();
    },
  );

  it.each([BranchStatus.INACTIVE, BranchStatus.ACTIVE])(
    'forbids branch-locked MANAGER from changing own branch status to %s without DB write',
    async (status) => {
      await expect(
        service.update(
          tenantId,
          managerActor,
          TenantRole.MANAGER,
          branch1Id,
          branch1Id,
          { status },
        ),
      ).rejects.toThrow(ForbiddenException);

      expect(updateMock).not.toHaveBeenCalled();
      expect(auditLogMock).not.toHaveBeenCalled();
    },
  );

  it('forbids branch-locked MANAGER from updating another branch', async () => {
    await expect(
      service.update(
        tenantId,
        managerActor,
        TenantRole.MANAGER,
        branch1Id,
        branch2Id,
        { name: 'Unauthorized Rename' },
      ),
    ).rejects.toThrow(ForbiddenException);

    expect(updateMock).not.toHaveBeenCalled();
  });

  it('rejects cross-tenant branch update with NotFoundException', async () => {
    await expect(
      service.update(
        '22222222-2222-4222-8222-222222222222',
        ownerActor,
        TenantRole.OWNER,
        null,
        branch1Id,
        { status: BranchStatus.INACTIVE },
      ),
    ).rejects.toThrow(NotFoundException);

    expect(updateMock).not.toHaveBeenCalled();
  });

  it('allows tenant-wide MANAGER and branch-locked MANAGER to update permitted non-status metadata', async () => {
    const res1 = await service.update(
      tenantId,
      managerActor,
      TenantRole.MANAGER,
      null,
      branch2Id,
      { name: 'Renamed By Tenant Mgr', geofenceRadius: 300 },
    );
    expect(res1.name).toBe('Renamed By Tenant Mgr');

    const res2 = await service.update(
      tenantId,
      managerActor,
      TenantRole.MANAGER,
      branch1Id,
      branch1Id,
      { address: 'Updated Address' },
    );
    expect(res2.address).toBe('Updated Address');
    expect(updateMock).toHaveBeenCalledTimes(2);
  });

  it.each([BranchStatus.INACTIVE, BranchStatus.ACTIVE])(
    'allows OWNER and SUPER_ADMIN to change branch status to %s',
    async (status) => {
      const ownerRes = await service.update(
        tenantId,
        ownerActor,
        TenantRole.OWNER,
        null,
        branch1Id,
        { status },
      );
      expect(ownerRes.status).toBe(status);

      const adminRes = await service.update(
        tenantId,
        superAdminActor,
        'SUPER_ADMIN',
        null,
        branch1Id,
        { status },
      );
      expect(adminRes.status).toBe(status);
    },
  );
});
