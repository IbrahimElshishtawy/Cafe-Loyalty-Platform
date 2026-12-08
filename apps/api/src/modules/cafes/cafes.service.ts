import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, TenantRole } from '@prisma/client';
import { randomBytes } from 'crypto';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../database/prisma.service';
import {
  PaginationQueryDto,
  buildPaginatedResult,
} from '../../common/dto/pagination.dto';
import { StaffAuthorizationService } from '../../common/services/staff-authorization.service';
import { AuditService } from '../audit/audit.service';
import { CreateCafeDto, UpdateCafeDto } from './dto/cafe.dto';

@Injectable()
export class CafesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly staffAuth: StaffAuthorizationService,
    private readonly auditService: AuditService,
  ) {}

  async create(tenantId: string, actorId: string, dto: CreateCafeDto) {
    const cafe = await this.prisma.$transaction(async (tx) => {
      const created = await tx.cafe.create({
        data: {
          tenantId,
          publicCode: `cf_${randomBytes(6).toString('hex')}`,
          name: dto.name.trim(),
          description: dto.description?.trim() ?? null,
          logoUrl: dto.logoUrl ?? null,
        },
      });

      await tx.loyaltyRule.create({
        data: {
          tenantId,
          cafeId: created.id,
          amountPerPoint:
            dto.amountPerPoint !== undefined
              ? new Prisma.Decimal(dto.amountPerPoint)
              : new Prisma.Decimal('10.00'),
          minRedeemPoints: dto.minRedeemPoints ?? 50,
          currency: dto.currency ?? 'EGP',
        },
      });

      return tx.cafe.findUniqueOrThrow({
        where: { id: created.id },
        include: { loyaltyRule: true },
      });
    });

    await this.auditService.log({
      tenantId,
      actorId,
      action: 'CAFE_CREATED',
      entityType: 'Cafe',
      entityId: cafe.id,
      metadata: { name: cafe.name },
    });

    return cafe;
  }

  async findAll(
    tenantId: string,
    actor: AuthenticatedUser,
    staffRole: TenantRole | 'SUPER_ADMIN',
    staffBranchId: string | null | undefined,
    query: PaginationQueryDto,
  ) {
    const authorizedCafeId = await this.staffAuth.resolveAuthorizedCafeId(
      actor,
      tenantId,
      staffRole,
      staffBranchId,
    );

    const where = {
      tenantId,
      deletedAt: null,
      ...(authorizedCafeId ? { id: authorizedCafeId } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.cafe.findMany({
        where,
        skip: query.skip,
        take: query.limit,
        orderBy: { createdAt: 'desc' },
        include: {
          loyaltyRule: true,
          _count: { select: { branches: true, memberships: true } },
        },
      }),
      this.prisma.cafe.count({ where }),
    ]);

    return buildPaginatedResult(items, total, query.page, query.limit);
  }

  async findOne(
    tenantId: string,
    actor: AuthenticatedUser,
    staffRole: TenantRole | 'SUPER_ADMIN',
    staffBranchId: string | null | undefined,
    cafeId: string,
  ) {
    await this.staffAuth.assertCafeAccess(
      actor,
      tenantId,
      staffRole,
      staffBranchId,
      cafeId,
    );

    const cafe = await this.prisma.cafe.findFirst({
      where: { id: cafeId, tenantId, deletedAt: null },
      include: {
        loyaltyRule: true,
        branches: {
          where: {
            deletedAt: null,
            ...((staffRole === TenantRole.CASHIER ||
              staffRole === TenantRole.MANAGER) &&
            staffBranchId
              ? { id: staffBranchId }
              : {}),
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!cafe) {
      throw new NotFoundException('Cafe not found');
    }

    return cafe;
  }

  async update(
    tenantId: string,
    actor: AuthenticatedUser,
    staffRole: TenantRole | 'SUPER_ADMIN',
    staffBranchId: string | null | undefined,
    cafeId: string,
    dto: UpdateCafeDto,
  ) {
    this.staffAuth.assertTenantWideManagement(
      actor,
      staffRole,
      staffBranchId,
      'update cafe-level settings',
    );

    if (dto.status !== undefined) {
      this.staffAuth.assertOwnerOrPlatformAdmin(
        actor,
        staffRole,
        'change cafe status',
      );
    }

    const existing = await this.prisma.cafe.findFirst({
      where: { id: cafeId, tenantId, deletedAt: null },
    });

    if (!existing) {
      throw new NotFoundException('Cafe not found');
    }

    const updated = await this.prisma.cafe.update({
      where: { id: existing.id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.description !== undefined
          ? { description: dto.description.trim() }
          : {}),
        ...(dto.logoUrl !== undefined ? { logoUrl: dto.logoUrl } : {}),
        ...(dto.status !== undefined ? { status: dto.status } : {}),
      },
      include: { loyaltyRule: true },
    });

    await this.auditService.log({
      tenantId,
      actorId: actor.id,
      action: 'CAFE_UPDATED',
      entityType: 'Cafe',
      entityId: updated.id,
      metadata: { status: updated.status },
    });

    return updated;
  }
}
