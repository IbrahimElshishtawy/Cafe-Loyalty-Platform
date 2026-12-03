import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  PlatformRole,
  TenantMemberStatus,
  TenantRole,
  UserStatus,
} from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import {
  PaginationQueryDto,
  buildPaginatedResult,
} from '../../common/dto/pagination.dto';
import { runWithTxRetry } from '../../common/services/staff-authorization.service';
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

  async listMembers(
    tenantId: string,
    query: PaginationQueryDto,
    staffRole?: TenantRole | 'SUPER_ADMIN',
    staffBranchId?: string | null,
  ) {
    const where = {
      tenantId,
      ...(staffRole === TenantRole.MANAGER && staffBranchId
        ? { branchId: staffBranchId }
        : {}),
    };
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
    staffRole: TenantRole | 'SUPER_ADMIN',
    staffBranchId: string | null | undefined,
  ) {
    const isSuperOrOwner =
      actor.platformRole === PlatformRole.SUPER_ADMIN ||
      staffRole === 'SUPER_ADMIN' ||
      staffRole === TenantRole.OWNER;

    if (dto.role === TenantRole.OWNER && !isSuperOrOwner) {
      throw new ForbiddenException(
        'Only a tenant OWNER can assign OWNER role',
      );
    }

    // Explicit branch-assigned MANAGER policy (AUD-002):
    // A branch-assigned MANAGER may ONLY add CASHIER accounts for their own assigned branch.
    // They must never create tenant-wide MANAGERs, other-branch MANAGERs, or staff in another branch.
    if (staffRole === TenantRole.MANAGER && staffBranchId) {
      if (dto.role !== TenantRole.CASHIER) {
        throw new ForbiddenException(
          'Branch-assigned managers can only add CASHIER staff for their own branch',
        );
      }
      if (!dto.branchId || dto.branchId !== staffBranchId) {
        throw new ForbiddenException(
          'Branch-assigned managers can only assign staff to their own branch',
        );
      }
    }

    // CASHIER must always have a non-null valid branchId (AUD-002)
    if (dto.role === TenantRole.CASHIER && !dto.branchId) {
      throw new BadRequestException(
        'CASHIER role requires a valid non-null branchId',
      );
    }

    const identifier = dto.identifier.trim();
    const targetUser = await this.prisma.user.findFirst({
      where: {
        deletedAt: null,
        status: UserStatus.ACTIVE,
        OR: [{ email: identifier.toLowerCase() }, { phone: identifier }],
      },
    });

    if (!targetUser) {
      throw new NotFoundException('Active user not found with provided email or phone');
    }

    if (dto.branchId) {
      const branch = await this.prisma.branch.findFirst({
        where: { id: dto.branchId, tenantId, deletedAt: null },
      });
      if (!branch) {
        throw new NotFoundException('Branch not found in this tenant');
      }
    }

    // Atomic quota enforcement (subscriptionPlan.maxStaff) + creation under tenant row lock
    const member = await runWithTxRetry(() =>
      this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`
          SELECT "id" FROM "tenants" WHERE "id" = ${tenantId}::uuid FOR UPDATE
        `;

        const tenant = await tx.tenant.findFirst({
          where: { id: tenantId, deletedAt: null },
          include: { subscriptionPlan: true },
        });
        if (!tenant) {
          throw new NotFoundException('Tenant not found');
        }

        const existing = await tx.tenantMember.findUnique({
          where: {
            tenantId_userId: { tenantId, userId: targetUser.id },
          },
        });
        if (existing) {
          throw new ConflictException('User is already a member of this tenant');
        }

        const maxStaff = tenant.subscriptionPlan?.maxStaff ?? 5;
        const currentStaffCount = await tx.tenantMember.count({
          where: {
            tenantId,
            status: { not: TenantMemberStatus.SUSPENDED },
          },
        });
        if (currentStaffCount >= maxStaff) {
          throw new ForbiddenException(
            `Subscription plan limit reached (max ${maxStaff} active staff members). Upgrade your plan to add more staff.`,
          );
        }

        return tx.tenantMember.create({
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
      }),
    );

    await this.auditService.log({
      tenantId,
      actorId: actor.id,
      action: 'TENANT_MEMBER_ADDED',
      entityType: 'TenantMember',
      entityId: member.id,
      metadata: {
        targetUserId: targetUser.id,
        role: dto.role,
        branchId: member.branchId,
      },
    });

    return member;
  }

  async updateMember(
    tenantId: string,
    memberId: string,
    dto: UpdateTenantMemberDto,
    actor: AuthenticatedUser,
  ) {
    if (dto.branchId) {
      const branch = await this.prisma.branch.findFirst({
        where: { id: dto.branchId, tenantId, deletedAt: null },
      });
      if (!branch) {
        throw new NotFoundException('Branch not found in this tenant');
      }
    }

    // Atomic check + update under tenant row lock prevents concurrent last-OWNER removal (AUD-003)
    const updated = await runWithTxRetry(() =>
      this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`
          SELECT "id" FROM "tenants" WHERE "id" = ${tenantId}::uuid FOR UPDATE
        `;

        const existing = await tx.tenantMember.findFirst({
          where: { id: memberId, tenantId },
        });
        if (!existing) {
          throw new NotFoundException('Tenant member not found');
        }

        const nextRole = dto.role ?? existing.role;
        const nextStatus = dto.status ?? existing.status;
        const nextBranchId =
          dto.branchId !== undefined ? dto.branchId : existing.branchId;

        if (nextRole === TenantRole.CASHIER && !nextBranchId) {
          throw new BadRequestException(
            'CASHIER role requires a valid non-null branchId',
          );
        }

        const isRemovingActiveOwner =
          existing.role === TenantRole.OWNER &&
          existing.status === TenantMemberStatus.ACTIVE &&
          (nextRole !== TenantRole.OWNER ||
            nextStatus !== TenantMemberStatus.ACTIVE);

        if (isRemovingActiveOwner) {
          const activeOwnerCount = await tx.tenantMember.count({
            where: {
              tenantId,
              role: TenantRole.OWNER,
              status: TenantMemberStatus.ACTIVE,
            },
          });
          if (activeOwnerCount <= 1) {
            throw new ConflictException(
              'Cannot demote or suspend the last active OWNER of this tenant',
            );
          }
        }

        return tx.tenantMember.update({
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
      }),
    );

    await this.auditService.log({
      tenantId,
      actorId: actor.id,
      action: 'TENANT_MEMBER_UPDATED',
      entityType: 'TenantMember',
      entityId: updated.id,
      metadata: {
        role: updated.role,
        status: updated.status,
        branchId: updated.branchId,
      },
    });

    return updated;
  }
}
