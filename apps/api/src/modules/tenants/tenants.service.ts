import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PlatformRole, TenantRole } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import {
  PaginationQueryDto,
  buildPaginatedResult,
} from '../../common/dto/pagination.dto';
import { AuditService } from '../audit/audit.service';
import {
  AddTenantMemberDto,
  CreateTenantDto,
  UpdateTenantMemberDto,
} from './dto/tenant.dto';

@Injectable()
export class TenantsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async create(dto: CreateTenantDto, actor: AuthenticatedUser) {
    const existingSlug = await this.prisma.tenant.findUnique({
      where: { slug: dto.slug },
    });
    if (existingSlug) {
      throw new ConflictException('Tenant slug is already in use');
    }

    const plan = await this.prisma.subscriptionPlan.findUnique({
      where: { code: dto.planCode || 'starter' },
    });

    const tenant = await this.prisma.$transaction(async (tx) => {
      const created = await tx.tenant.create({
        data: {
          name: dto.name.trim(),
          slug: dto.slug.trim().toLowerCase(),
          subscriptionPlanId: plan?.id ?? null,
        },
        include: { subscriptionPlan: true },
      });

      await tx.tenantMember.create({
        data: {
          tenantId: created.id,
          userId: actor.id,
          role: TenantRole.OWNER,
        },
      });

      return created;
    });

    await this.auditService.log({
      tenantId: tenant.id,
      actorId: actor.id,
      action: 'TENANT_CREATED',
      entityType: 'Tenant',
      entityId: tenant.id,
      metadata: { slug: tenant.slug },
    });

    return tenant;
  }

  async findAll(actor: AuthenticatedUser, query: PaginationQueryDto) {
    if (actor.platformRole === PlatformRole.SUPER_ADMIN) {
      const where = { deletedAt: null };
      const [items, total] = await Promise.all([
        this.prisma.tenant.findMany({
          where,
          skip: query.skip,
          take: query.limit,
          orderBy: { createdAt: 'desc' },
          include: { subscriptionPlan: true },
        }),
        this.prisma.tenant.count({ where }),
      ]);
      return buildPaginatedResult(items, total, query.page, query.limit);
    }

    const where = {
      deletedAt: null,
      members: {
        some: {
          userId: actor.id,
          status: 'ACTIVE' as const,
        },
      },
    };

    const [items, total] = await Promise.all([
      this.prisma.tenant.findMany({
        where,
        skip: query.skip,
        take: query.limit,
        orderBy: { createdAt: 'desc' },
        include: { subscriptionPlan: true },
      }),
      this.prisma.tenant.count({ where }),
    ]);

    return buildPaginatedResult(items, total, query.page, query.limit);
  }

  async listMembers(tenantId: string, query: PaginationQueryDto) {
    const where = { tenantId };
    const [items, total] = await Promise.all([
      this.prisma.tenantMember.findMany({
        where,
        skip: query.skip,
        take: query.limit,
        orderBy: { createdAt: 'desc' },
        include: {
          user: {
            select: {
              id: true,
              fullName: true,
              email: true,
              phone: true,
              status: true,
            },
          },
          branch: {
            select: {
              id: true,
              name: true,
            },
          },
        },
      }),
      this.prisma.tenantMember.count({ where }),
    ]);

    return buildPaginatedResult(items, total, query.page, query.limit);
  }

  async addMember(
    tenantId: string,
    dto: AddTenantMemberDto,
    actor: AuthenticatedUser,
  ) {
    if (
      dto.role === TenantRole.OWNER &&
      actor.platformRole !== PlatformRole.SUPER_ADMIN
    ) {
      const actorMember = await this.prisma.tenantMember.findUnique({
        where: { tenantId_userId: { tenantId, userId: actor.id } },
        select: { role: true },
      });
      if (actorMember?.role !== TenantRole.OWNER) {
        throw new ForbiddenException(
          'Only a tenant OWNER can assign OWNER role',
        );
      }
    }

    const identifier = dto.identifier.trim();
    const targetUser = await this.prisma.user.findFirst({
      where: {
        deletedAt: null,
        OR: [{ email: identifier.toLowerCase() }, { phone: identifier }],
      },
    });

    if (!targetUser) {
      throw new NotFoundException('User not found with provided email or phone');
    }

    if (dto.branchId) {
      const branch = await this.prisma.branch.findFirst({
        where: { id: dto.branchId, tenantId, deletedAt: null },
      });
      if (!branch) {
        throw new NotFoundException('Branch not found in this tenant');
      }
    }

    const existing = await this.prisma.tenantMember.findUnique({
      where: {
        tenantId_userId: { tenantId, userId: targetUser.id },
      },
    });
    if (existing) {
      throw new ConflictException('User is already a member of this tenant');
    }

    const member = await this.prisma.tenantMember.create({
      data: {
        tenantId,
        userId: targetUser.id,
        role: dto.role,
        branchId: dto.branchId ?? null,
      },
      include: {
        user: {
          select: { id: true, fullName: true, email: true, phone: true },
        },
        branch: {
          select: { id: true, name: true },
        },
      },
    });

    await this.auditService.log({
      tenantId,
      actorId: actor.id,
      action: 'TENANT_MEMBER_ADDED',
      entityType: 'TenantMember',
      entityId: member.id,
      metadata: { targetUserId: targetUser.id, role: dto.role },
    });

    return member;
  }

  async updateMember(
    tenantId: string,
    memberId: string,
    dto: UpdateTenantMemberDto,
    actor: AuthenticatedUser,
  ) {
    const existing = await this.prisma.tenantMember.findFirst({
      where: { id: memberId, tenantId },
    });
    if (!existing) {
      throw new NotFoundException('Tenant member not found');
    }

    if (dto.branchId) {
      const branch = await this.prisma.branch.findFirst({
        where: { id: dto.branchId, tenantId, deletedAt: null },
      });
      if (!branch) {
        throw new NotFoundException('Branch not found in this tenant');
      }
    }

    const updated = await this.prisma.tenantMember.update({
      where: { id: existing.id },
      data: {
        ...(dto.role !== undefined ? { role: dto.role } : {}),
        ...(dto.status !== undefined ? { status: dto.status } : {}),
        ...(dto.branchId !== undefined ? { branchId: dto.branchId } : {}),
      },
      include: {
        user: {
          select: { id: true, fullName: true, email: true, phone: true },
        },
        branch: {
          select: { id: true, name: true },
        },
      },
    });

    await this.auditService.log({
      tenantId,
      actorId: actor.id,
      action: 'TENANT_MEMBER_UPDATED',
      entityType: 'TenantMember',
      entityId: updated.id,
      metadata: { role: updated.role, status: updated.status },
    });

    return updated;
  }
}
