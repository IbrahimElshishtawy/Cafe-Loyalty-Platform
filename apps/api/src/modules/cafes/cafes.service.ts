import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import {
  PaginationQueryDto,
  buildPaginatedResult,
} from '../../common/dto/pagination.dto';
import { AuditService } from '../audit/audit.service';
import { CreateCafeDto, UpdateCafeDto } from './dto/cafe.dto';

@Injectable()
export class CafesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async create(tenantId: string, actorId: string, dto: CreateCafeDto) {
    const cafe = await this.prisma.$transaction(async (tx) => {
      const created = await tx.cafe.create({
        data: {
          tenantId,
          name: dto.name.trim(),
          description: dto.description?.trim() ?? null,
          logoUrl: dto.logoUrl ?? null,
        },
      });

      await tx.loyaltyRule.create({
        data: {
          tenantId,
          cafeId: created.id,
          amountPerPoint: dto.amountPerPoint ?? 10,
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

  async findAll(tenantId: string, query: PaginationQueryDto) {
    const where = { tenantId, deletedAt: null };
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

  async findOne(tenantId: string, cafeId: string) {
    const cafe = await this.prisma.cafe.findFirst({
      where: { id: cafeId, tenantId, deletedAt: null },
      include: {
        loyaltyRule: true,
        branches: {
          where: { deletedAt: null },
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
    actorId: string,
    cafeId: string,
    dto: UpdateCafeDto,
  ) {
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
      actorId,
      action: 'CAFE_UPDATED',
      entityType: 'Cafe',
      entityId: updated.id,
      metadata: { status: updated.status },
    });

    return updated;
  }
}
