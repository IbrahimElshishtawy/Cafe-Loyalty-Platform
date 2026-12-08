import { ForbiddenException } from '@nestjs/common';
import { CafeStatus, PlatformRole, Prisma, TenantRole } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { StaffAuthorizationService } from '../../common/services/staff-authorization.service';
import { CafesService } from './cafes.service';
import { CreateCafeDto } from './dto/cafe.dto';

describe('CafesService & CreateCafeDto (Phase 6.2.4.1 Remediation)', () => {
  const tenantId = '11111111-1111-4111-8111-111111111111';
  const cafeId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const branchId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

  let prisma: any;
  let auditService: any;
  let staffAuth: StaffAuthorizationService;
  let service: CafesService;

  beforeEach(() => {
    prisma = {
      cafe: {
        findFirst: jest.fn().mockResolvedValue({
          id: cafeId,
          tenantId,
          name: 'Original Cafe',
          status: CafeStatus.ACTIVE,
        }),
        update: jest.fn().mockImplementation(async ({ data }) => ({
          id: cafeId,
          tenantId,
          name: data.name ?? 'Original Cafe',
          status: data.status ?? CafeStatus.ACTIVE,
          loyaltyRule: null,
        })),
      },
      $transaction: jest.fn(),
    };
    auditService = { log: jest.fn().mockResolvedValue(undefined) };
    staffAuth = new StaffAuthorizationService(prisma);
    service = new CafesService(prisma, staffAuth, auditService);
  });

  describe('AUD-6.2.4-H1 — Cafe status authorization', () => {
    const managerActor = {
      id: 'u-mgr',
      platformRole: PlatformRole.USER,
    } as any;
    const ownerActor = {
      id: 'u-owner',
      platformRole: PlatformRole.USER,
    } as any;
    const superAdminActor = {
      id: 'u-admin',
      platformRole: PlatformRole.SUPER_ADMIN,
    } as any;

    it.each([CafeStatus.INACTIVE, CafeStatus.SUSPENDED, CafeStatus.ACTIVE])(
      'forbids tenant-wide MANAGER from changing cafe status to %s without touching DB',
      async (status) => {
        await expect(
          service.update(
            tenantId,
            managerActor,
            TenantRole.MANAGER,
            null,
            cafeId,
            { status },
          ),
        ).rejects.toThrow(ForbiddenException);

        expect(prisma.cafe.update).not.toHaveBeenCalled();
      },
    );

    it('allows tenant-wide MANAGER to update metadata when status is absent', async () => {
      const updated = await service.update(
        tenantId,
        managerActor,
        TenantRole.MANAGER,
        null,
        cafeId,
        { name: 'Updated Cafe', description: 'Refined bio' },
      );

      expect(prisma.cafe.update).toHaveBeenCalledTimes(1);
      expect(updated.name).toBe('Updated Cafe');
    });

    it('forbids branch-locked MANAGER from both metadata and status updates', async () => {
      await expect(
        service.update(
          tenantId,
          managerActor,
          TenantRole.MANAGER,
          branchId,
          cafeId,
          { name: 'Blocked' },
        ),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        service.update(
          tenantId,
          managerActor,
          TenantRole.MANAGER,
          branchId,
          cafeId,
          { status: CafeStatus.SUSPENDED },
        ),
      ).rejects.toThrow(ForbiddenException);

      expect(prisma.cafe.update).not.toHaveBeenCalled();
    });

    it.each([CafeStatus.INACTIVE, CafeStatus.SUSPENDED, CafeStatus.ACTIVE])(
      'allows OWNER to change cafe status to %s',
      async (status) => {
        const updated = await service.update(
          tenantId,
          ownerActor,
          TenantRole.OWNER,
          null,
          cafeId,
          { status },
        );

        expect(prisma.cafe.update).toHaveBeenCalledTimes(1);
        expect(updated.status).toBe(status);
      },
    );

    it('allows SUPER_ADMIN with tenant context to change cafe status', async () => {
      const updated = await service.update(
        tenantId,
        superAdminActor,
        'SUPER_ADMIN',
        null,
        cafeId,
        { status: CafeStatus.SUSPENDED },
      );

      expect(prisma.cafe.update).toHaveBeenCalledTimes(1);
      expect(updated.status).toBe(CafeStatus.SUSPENDED);
    });
  });

  describe('AUD-6.2.4-M2 — CreateCafeDto Decimal(10, 2) validation & exact persistence', () => {
    it.each(['1', '1.00', '12.50', '99999999.99', 10, 1])(
      'accepts valid amountPerPoint=%p',
      async (amountPerPoint) => {
        const dto = plainToInstance(CreateCafeDto, {
          name: 'Valid Cafe',
          amountPerPoint,
        });
        const errors = await validate(dto);
        expect(errors).toHaveLength(0);
        expect(typeof dto.amountPerPoint).toBe('string');
      },
    );

    it.each([
      '0',
      '0.99',
      '-1',
      '-10.50',
      '100000000',
      '99999999.999',
      '99999999999999999.99',
      'abc',
      '10.',
      '.50',
      '1e5',
      '',
    ])('rejects invalid amountPerPoint=%p', async (amountPerPoint) => {
      const dto = plainToInstance(CreateCafeDto, {
        name: 'Invalid Cafe',
        amountPerPoint,
      });
      const errors = await validate(dto);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors[0].property).toBe('amountPerPoint');
    });

    it('persists exact Prisma.Decimal from decimal string without float drift', async () => {
      let capturedRuleData: any = null;
      prisma.$transaction.mockImplementation(async (cb: any) =>
        cb({
          cafe: {
            create: jest.fn().mockResolvedValue({ id: cafeId, name: 'Exact' }),
            findUniqueOrThrow: jest.fn().mockResolvedValue({
              id: cafeId,
              name: 'Exact',
              loyaltyRule: { amountPerPoint: new Prisma.Decimal('99999999.99') },
            }),
          },
          loyaltyRule: {
            create: jest.fn().mockImplementation(async ({ data }) => {
              capturedRuleData = data;
              return data;
            }),
          },
        }),
      );

      await service.create(tenantId, 'u-owner', {
        name: 'Exact',
        amountPerPoint: '99999999.99',
        minRedeemPoints: 50,
        currency: 'EGP',
      });

      expect(capturedRuleData.amountPerPoint).toBeInstanceOf(Prisma.Decimal);
      expect(capturedRuleData.amountPerPoint.toFixed(2)).toBe('99999999.99');
    });
  });
});
