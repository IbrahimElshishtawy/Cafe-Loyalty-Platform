import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  BranchStatus,
  CafeStatus,
  LoyaltyProgramStatus,
  LoyaltyTransactionType,
  PlatformRole,
  Prisma,
  PurchaseStatus,
  RedemptionStatus,
  RewardStatus,
  TenantRole,
  TenantStatus,
  UserStatus,
  VisitStatus,
} from '@prisma/client';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import {
  PaginationQueryDto,
  buildPaginatedResult,
} from '../../common/dto/pagination.dto';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import {
  ListPlatformAuditLogsQueryDto,
  ListPlatformBranchesQueryDto,
  ListPlatformCafesQueryDto,
  ListPlatformTenantsQueryDto,
  PlatformCreateTenantDto,
  PlatformUpdateCafeDto,
  PlatformUpdateTenantDto,
  UpdateBranchStatusDto,
  UpdateCafeStatusDto,
  UpdateTenantStatusDto,
} from './dto/platform-admin.dto';

function formatDecimal(value: Prisma.Decimal | number | string | null | undefined): string {
  if (value === null || value === undefined) return '0.00';
  if (value instanceof Prisma.Decimal) return value.toFixed(2);
  return Number(value).toFixed(2);
}

@Injectable()
export class PlatformAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  // ==========================================================================
  // 1. Tenant Management
  // ==========================================================================

  async listTenants(query: ListPlatformTenantsQueryDto) {
    const search = query.search?.trim();
    const where: Prisma.TenantWhereInput = {
      deletedAt: null,
      ...(query.status ? { status: query.status } : {}),
      ...(query.planCode
        ? { subscriptionPlan: { code: query.planCode.trim().toLowerCase() } }
        : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' } },
              { slug: { contains: search, mode: 'insensitive' } },
              {
                members: {
                  some: {
                    role: TenantRole.OWNER,
                    user: {
                      OR: [
                        { fullName: { contains: search, mode: 'insensitive' } },
                        { email: { contains: search, mode: 'insensitive' } },
                      ],
                    },
                  },
                },
              },
            ],
          }
        : {}),
    };

    const [tenants, total] = await Promise.all([
      this.prisma.tenant.findMany({
        where,
        skip: query.skip,
        take: query.limit,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          name: true,
          slug: true,
          status: true,
          createdAt: true,
          updatedAt: true,
          subscriptionPlan: {
            select: {
              id: true,
              code: true,
              name: true,
              maxBranches: true,
              maxStaff: true,
            },
          },
          members: {
            where: { role: TenantRole.OWNER },
            select: {
              id: true,
              status: true,
              user: {
                select: {
                  id: true,
                  fullName: true,
                  email: true,
                  phone: true,
                  status: true,
                },
              },
            },
          },
          _count: {
            select: {
              cafes: { where: { deletedAt: null } },
              branches: { where: { deletedAt: null } },
              members: true,
              memberships: true,
            },
          },
        },
      }),
      this.prisma.tenant.count({ where }),
    ]);

    const data = tenants.map((t) => ({
      id: t.id,
      name: t.name,
      slug: t.slug,
      status: t.status,
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
      subscriptionPlan: t.subscriptionPlan,
      owners: t.members.map((m) => ({
        memberId: m.id,
        memberStatus: m.status,
        ...m.user,
      })),
      counts: {
        cafes: t._count.cafes,
        branches: t._count.branches,
        staffMembers: t._count.members,
        customers: t._count.memberships,
      },
    }));

    return buildPaginatedResult(data, total, query.page, query.limit);
  }

  async getTenantDetails(tenantId: string) {
    const tenant = await this.prisma.tenant.findFirst({
      where: { id: tenantId, deletedAt: null },
      select: {
        id: true,
        name: true,
        slug: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        subscriptionPlan: {
          select: {
            id: true,
            code: true,
            name: true,
            maxBranches: true,
            maxStaff: true,
            geofencingEnabled: true,
            campaignsEnabled: true,
          },
        },
        members: {
          where: { role: TenantRole.OWNER },
          select: {
            id: true,
            role: true,
            status: true,
            createdAt: true,
            user: {
              select: {
                id: true,
                fullName: true,
                email: true,
                phone: true,
                status: true,
                createdAt: true,
              },
            },
          },
        },
        cafes: {
          where: { deletedAt: null },
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            name: true,
            status: true,
            createdAt: true,
            _count: {
              select: {
                branches: { where: { deletedAt: null } },
                memberships: true,
              },
            },
          },
        },
        branches: {
          where: { deletedAt: null },
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            cafeId: true,
            name: true,
            address: true,
            status: true,
            createdAt: true,
          },
        },
      },
    });

    if (!tenant) {
      throw new NotFoundException('Tenant not found');
    }

    const [purchaseAgg, refundAgg, activeRewards, totalCustomers, staffCount] =
      await Promise.all([
        this.prisma.purchase.aggregate({
          where: { tenantId, status: PurchaseStatus.COMPLETED },
          _count: { _all: true },
          _sum: { amount: true },
        }),
        this.prisma.purchase.aggregate({
          where: { tenantId, status: PurchaseStatus.REFUNDED },
          _count: { _all: true },
          _sum: { amount: true },
        }),
        this.prisma.reward.count({
          where: { tenantId, deletedAt: null, status: RewardStatus.ACTIVE },
        }),
        this.prisma.membership.count({ where: { tenantId } }),
        this.prisma.tenantMember.count({ where: { tenantId } }),
      ]);

    return {
      id: tenant.id,
      name: tenant.name,
      slug: tenant.slug,
      status: tenant.status,
      createdAt: tenant.createdAt,
      updatedAt: tenant.updatedAt,
      subscriptionPlan: tenant.subscriptionPlan,
      owners: tenant.members.map((m) => ({
        memberId: m.id,
        memberStatus: m.status,
        assignedAt: m.createdAt,
        ...m.user,
      })),
      cafes: tenant.cafes.map((c) => ({
        id: c.id,
        name: c.name,
        status: c.status,
        createdAt: c.createdAt,
        branchesCount: c._count.branches,
        customersCount: c._count.memberships,
      })),
      branches: tenant.branches,
      statistics: {
        totalCafes: tenant.cafes.length,
        totalBranches: tenant.branches.length,
        totalStaff: staffCount,
        totalCustomers,
        activeRewards,
        totalPurchases: purchaseAgg._count._all,
        totalRevenue: formatDecimal(purchaseAgg._sum.amount),
        totalRefunds: refundAgg._count._all,
        totalRefundedAmount: formatDecimal(refundAgg._sum.amount),
      },
    };
  }

  async createTenant(
    dto: PlatformCreateTenantDto,
    actor: AuthenticatedUser,
    ipAddress?: string | null,
  ) {
    const normalizedSlug = dto.slug.trim().toLowerCase();
    const existingSlug = await this.prisma.tenant.findUnique({
      where: { slug: normalizedSlug },
    });
    if (existingSlug) {
      throw new ConflictException('Tenant slug is already in use');
    }

    let ownerUserId = actor.id;
    if (dto.ownerIdentifier?.trim()) {
      const id = dto.ownerIdentifier.trim();
      const targetOwner = await this.prisma.user.findFirst({
        where: {
          deletedAt: null,
          status: UserStatus.ACTIVE,
          OR: [{ email: id.toLowerCase() }, { phone: id }],
        },
        select: { id: true },
      });
      if (!targetOwner) {
        throw new NotFoundException(
          'Active owner user not found with provided email or phone',
        );
      }
      ownerUserId = targetOwner.id;
    }

    const planCode = (dto.planCode ?? 'starter').trim().toLowerCase();
    const plan = await this.prisma.subscriptionPlan.findUnique({
      where: { code: planCode },
    });
    if (dto.planCode && !plan) {
      throw new BadRequestException(`Unknown subscription plan: ${planCode}`);
    }

    return this.prisma.$transaction(async (tx) => {
      const created = await tx.tenant.create({
        data: {
          name: dto.name.trim(),
          slug: normalizedSlug,
          subscriptionPlanId: plan?.id ?? null,
        },
        select: {
          id: true,
          name: true,
          slug: true,
          status: true,
          createdAt: true,
          updatedAt: true,
          subscriptionPlan: {
            select: { id: true, code: true, name: true, maxBranches: true, maxStaff: true },
          },
        },
      });

      await tx.tenantMember.create({
        data: {
          tenantId: created.id,
          userId: ownerUserId,
          role: TenantRole.OWNER,
        },
      });

      await this.auditService.logInTx(tx, {
        tenantId: created.id,
        actorId: actor.id,
        actorRole: PlatformRole.SUPER_ADMIN,
        action: 'PLATFORM_TENANT_CREATED',
        entityType: 'Tenant',
        entityId: created.id,
        status: 'SUCCESS',
        metadata: {
          slug: created.slug,
          ownerUserId,
          planCode: plan?.code ?? null,
        },
        ipAddress,
      });

      return created;
    });
  }

  async updateTenant(
    tenantId: string,
    dto: PlatformUpdateTenantDto,
    actor: AuthenticatedUser,
    ipAddress?: string | null,
  ) {
    const existing = await this.prisma.tenant.findFirst({
      where: { id: tenantId, deletedAt: null },
      select: { id: true, name: true, slug: true, subscriptionPlanId: true },
    });
    if (!existing) {
      throw new NotFoundException('Tenant not found');
    }

    let nextSlug: string | undefined;
    if (dto.slug !== undefined) {
      nextSlug = dto.slug.trim().toLowerCase();
      if (nextSlug !== existing.slug) {
        const conflict = await this.prisma.tenant.findUnique({
          where: { slug: nextSlug },
          select: { id: true },
        });
        if (conflict) {
          throw new ConflictException('Tenant slug is already in use');
        }
      }
    }

    let nextPlanId: string | undefined;
    if (dto.planCode !== undefined) {
      const plan = await this.prisma.subscriptionPlan.findUnique({
        where: { code: dto.planCode.trim().toLowerCase() },
        select: { id: true },
      });
      if (!plan) {
        throw new BadRequestException(`Unknown subscription plan: ${dto.planCode}`);
      }
      nextPlanId = plan.id;
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.tenant.update({
        where: { id: existing.id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(nextSlug !== undefined ? { slug: nextSlug } : {}),
          ...(nextPlanId !== undefined ? { subscriptionPlanId: nextPlanId } : {}),
        },
        select: {
          id: true,
          name: true,
          slug: true,
          status: true,
          createdAt: true,
          updatedAt: true,
          subscriptionPlan: {
            select: { id: true, code: true, name: true, maxBranches: true, maxStaff: true },
          },
        },
      });

      await this.auditService.logInTx(tx, {
        tenantId: updated.id,
        actorId: actor.id,
        actorRole: PlatformRole.SUPER_ADMIN,
        action: 'PLATFORM_TENANT_UPDATED',
        entityType: 'Tenant',
        entityId: updated.id,
        status: 'SUCCESS',
        metadata: {
          previousName: existing.name,
          nextName: updated.name,
          previousSlug: existing.slug,
          nextSlug: updated.slug,
          planCode: updated.subscriptionPlan?.code ?? null,
        },
        ipAddress,
      });

      return updated;
    });
  }

  async updateTenantStatus(
    tenantId: string,
    dto: UpdateTenantStatusDto,
    actor: AuthenticatedUser,
    ipAddress?: string | null,
  ) {
    const existing = await this.prisma.tenant.findFirst({
      where: { id: tenantId, deletedAt: null },
      select: { id: true, name: true, slug: true, status: true },
    });
    if (!existing) {
      throw new NotFoundException('Tenant not found');
    }

    const action =
      dto.status === TenantStatus.SUSPENDED
        ? 'PLATFORM_TENANT_SUSPENDED'
        : dto.status === TenantStatus.ACTIVE
          ? 'PLATFORM_TENANT_ACTIVATED'
          : 'PLATFORM_TENANT_STATUS_UPDATED';

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.tenant.update({
        where: { id: existing.id },
        data: { status: dto.status },
        select: {
          id: true,
          name: true,
          slug: true,
          status: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      await this.auditService.logInTx(tx, {
        tenantId: updated.id,
        actorId: actor.id,
        actorRole: PlatformRole.SUPER_ADMIN,
        action,
        entityType: 'Tenant',
        entityId: updated.id,
        status: 'SUCCESS',
        metadata: {
          previousStatus: existing.status,
          nextStatus: updated.status,
          reason: dto.reason?.trim() ?? null,
        },
        ipAddress,
      });

      return updated;
    });
  }

  async getTenantActivity(tenantId: string, query: PaginationQueryDto) {
    const tenant = await this.prisma.tenant.findFirst({
      where: { id: tenantId, deletedAt: null },
      select: { id: true },
    });
    if (!tenant) {
      throw new NotFoundException('Tenant not found');
    }

    const where: Prisma.AuditLogWhereInput = { tenantId };
    const [logs, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        skip: query.skip,
        take: query.limit,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          tenantId: true,
          actorId: true,
          actorRole: true,
          action: true,
          entityType: true,
          entityId: true,
          status: true,
          metadata: true,
          createdAt: true,
          actor: {
            select: {
              id: true,
              fullName: true,
              email: true,
              platformRole: true,
            },
          },
        },
      }),
      this.prisma.auditLog.count({ where }),
    ]);

    return buildPaginatedResult(logs, total, query.page, query.limit);
  }

  // ==========================================================================
  // 2. Cafe Management
  // ==========================================================================

  async listCafes(query: ListPlatformCafesQueryDto) {
    const search = query.search?.trim();
    const where: Prisma.CafeWhereInput = {
      deletedAt: null,
      tenant: { deletedAt: null },
      ...(query.tenantId ? { tenantId: query.tenantId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' } },
              { tenant: { name: { contains: search, mode: 'insensitive' } } },
              { tenant: { slug: { contains: search, mode: 'insensitive' } } },
              {
                tenant: {
                  members: {
                    some: {
                      role: TenantRole.OWNER,
                      user: {
                        OR: [
                          { fullName: { contains: search, mode: 'insensitive' } },
                          { email: { contains: search, mode: 'insensitive' } },
                        ],
                      },
                    },
                  },
                },
              },
            ],
          }
        : {}),
    };

    const [cafes, total] = await Promise.all([
      this.prisma.cafe.findMany({
        where,
        skip: query.skip,
        take: query.limit,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          tenantId: true,
          name: true,
          description: true,
          logoUrl: true,
          status: true,
          createdAt: true,
          updatedAt: true,
          tenant: {
            select: { id: true, name: true, slug: true, status: true },
          },
          loyaltyPrograms: {
            select: { id: true, name: true, type: true, status: true },
            orderBy: { createdAt: 'desc' },
          },
          _count: {
            select: {
              branches: { where: { deletedAt: null } },
              memberships: true,
              rewards: { where: { deletedAt: null, status: RewardStatus.ACTIVE } },
            },
          },
        },
      }),
      this.prisma.cafe.count({ where }),
    ]);

    const cafeIds = cafes.map((c) => c.id);
    const purchaseStats = cafeIds.length
      ? await this.prisma.purchase.groupBy({
          by: ['cafeId'],
          where: { cafeId: { in: cafeIds }, status: PurchaseStatus.COMPLETED },
          _count: { _all: true },
          _sum: { amount: true },
        })
      : [];

    const purchaseMap = new Map(
      purchaseStats.map((row) => [
        row.cafeId,
        {
          totalPurchases: row._count._all,
          totalRevenue: formatDecimal(row._sum.amount),
        },
      ]),
    );

    const data = cafes.map((c) => {
      const activeProgram =
        c.loyaltyPrograms.find((p) => p.status === LoyaltyProgramStatus.ACTIVE) ??
        null;
      const pStat = purchaseMap.get(c.id) ?? {
        totalPurchases: 0,
        totalRevenue: '0.00',
      };
      return {
        id: c.id,
        tenantId: c.tenantId,
        name: c.name,
        description: c.description,
        logoUrl: c.logoUrl,
        status: c.status,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
        tenant: c.tenant,
        loyaltyProgramStatus: activeProgram
          ? {
              hasActiveProgram: true,
              activeProgramId: activeProgram.id,
              activeProgramName: activeProgram.name,
              activeProgramType: activeProgram.type,
              totalPrograms: c.loyaltyPrograms.length,
            }
          : {
              hasActiveProgram: false,
              activeProgramId: null,
              activeProgramName: null,
              activeProgramType: null,
              totalPrograms: c.loyaltyPrograms.length,
            },
        statistics: {
          branchesCount: c._count.branches,
          customersCount: c._count.memberships,
          activeRewardsCount: c._count.rewards,
          totalPurchases: pStat.totalPurchases,
          totalRevenue: pStat.totalRevenue,
        },
      };
    });

    return buildPaginatedResult(data, total, query.page, query.limit);
  }

  async getCafeDetails(cafeId: string) {
    const cafe = await this.prisma.cafe.findFirst({
      where: { id: cafeId, deletedAt: null, tenant: { deletedAt: null } },
      select: {
        id: true,
        tenantId: true,
        name: true,
        description: true,
        logoUrl: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        tenant: {
          select: { id: true, name: true, slug: true, status: true },
        },
        branches: {
          where: { deletedAt: null },
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            name: true,
            address: true,
            status: true,
            createdAt: true,
          },
        },
        loyaltyPrograms: {
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            name: true,
            type: true,
            status: true,
            version: true,
            createdAt: true,
            updatedAt: true,
          },
        },
        loyaltyRule: {
          select: {
            amountPerPoint: true,
            minRedeemPoints: true,
            pointsExpiryDays: true,
            currency: true,
          },
        },
      },
    });

    if (!cafe) {
      throw new NotFoundException('Cafe not found');
    }

    const [
      customersCount,
      purchaseAgg,
      refundAgg,
      earnAgg,
      redeemAgg,
      activeRewards,
      redemptionsCount,
    ] = await Promise.all([
      this.prisma.membership.count({ where: { cafeId: cafe.id } }),
      this.prisma.purchase.aggregate({
        where: { cafeId: cafe.id, status: PurchaseStatus.COMPLETED },
        _count: { _all: true },
        _sum: { amount: true },
      }),
      this.prisma.purchase.aggregate({
        where: { cafeId: cafe.id, status: PurchaseStatus.REFUNDED },
        _count: { _all: true },
        _sum: { amount: true },
      }),
      this.prisma.loyaltyTransaction.aggregate({
        where: { cafeId: cafe.id, transactionType: LoyaltyTransactionType.EARN },
        _sum: { points: true },
      }),
      this.prisma.loyaltyTransaction.aggregate({
        where: { cafeId: cafe.id, transactionType: LoyaltyTransactionType.REDEEM },
        _sum: { points: true },
      }),
      this.prisma.reward.count({
        where: { cafeId: cafe.id, deletedAt: null, status: RewardStatus.ACTIVE },
      }),
      this.prisma.rewardRedemption.count({
        where: { cafeId: cafe.id, status: RedemptionStatus.COMPLETED },
      }),
    ]);

    return {
      ...cafe,
      statistics: {
        totalBranches: cafe.branches.length,
        totalCustomers: customersCount,
        activeRewards,
        totalPurchases: purchaseAgg._count._all,
        totalRevenue: formatDecimal(purchaseAgg._sum.amount),
        totalRefunds: refundAgg._count._all,
        totalRefundedAmount: formatDecimal(refundAgg._sum.amount),
        totalPointsIssued: earnAgg._sum.points ?? 0,
        totalPointsRedeemed: Math.abs(redeemAgg._sum.points ?? 0),
        totalRedemptions: redemptionsCount,
      },
    };
  }

  async updateCafe(
    cafeId: string,
    dto: PlatformUpdateCafeDto,
    actor: AuthenticatedUser,
    ipAddress?: string | null,
  ) {
    const existing = await this.prisma.cafe.findFirst({
      where: { id: cafeId, deletedAt: null },
      select: { id: true, tenantId: true, name: true, description: true, logoUrl: true },
    });
    if (!existing) {
      throw new NotFoundException('Cafe not found');
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.cafe.update({
        where: { id: existing.id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.description !== undefined
            ? { description: dto.description.trim() }
            : {}),
          ...(dto.logoUrl !== undefined ? { logoUrl: dto.logoUrl } : {}),
        },
        select: {
          id: true,
          tenantId: true,
          name: true,
          description: true,
          logoUrl: true,
          status: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      await this.auditService.logInTx(tx, {
        tenantId: existing.tenantId,
        actorId: actor.id,
        actorRole: PlatformRole.SUPER_ADMIN,
        action: 'PLATFORM_CAFE_UPDATED',
        entityType: 'Cafe',
        entityId: updated.id,
        status: 'SUCCESS',
        metadata: {
          previousName: existing.name,
          nextName: updated.name,
        },
        ipAddress,
      });

      return updated;
    });
  }

  async updateCafeStatus(
    cafeId: string,
    dto: UpdateCafeStatusDto,
    actor: AuthenticatedUser,
    ipAddress?: string | null,
  ) {
    const existing = await this.prisma.cafe.findFirst({
      where: { id: cafeId, deletedAt: null },
      select: { id: true, tenantId: true, name: true, status: true },
    });
    if (!existing) {
      throw new NotFoundException('Cafe not found');
    }

    const action =
      dto.status === CafeStatus.SUSPENDED
        ? 'PLATFORM_CAFE_SUSPENDED'
        : dto.status === CafeStatus.ACTIVE
          ? 'PLATFORM_CAFE_ACTIVATED'
          : 'PLATFORM_CAFE_STATUS_UPDATED';

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.cafe.update({
        where: { id: existing.id },
        data: { status: dto.status },
        select: {
          id: true,
          tenantId: true,
          name: true,
          status: true,
          updatedAt: true,
        },
      });

      await this.auditService.logInTx(tx, {
        tenantId: existing.tenantId,
        actorId: actor.id,
        actorRole: PlatformRole.SUPER_ADMIN,
        action,
        entityType: 'Cafe',
        entityId: updated.id,
        status: 'SUCCESS',
        metadata: {
          previousStatus: existing.status,
          nextStatus: updated.status,
          reason: dto.reason?.trim() ?? null,
        },
        ipAddress,
      });

      return updated;
    });
  }

  // ==========================================================================
  // 3. Branch Management
  // ==========================================================================

  async listBranches(query: ListPlatformBranchesQueryDto) {
    const search = query.search?.trim();
    const where: Prisma.BranchWhereInput = {
      deletedAt: null,
      tenant: { deletedAt: null },
      cafe: { deletedAt: null },
      ...(query.tenantId ? { tenantId: query.tenantId } : {}),
      ...(query.cafeId ? { cafeId: query.cafeId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' } },
              { address: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [branches, total] = await Promise.all([
      this.prisma.branch.findMany({
        where,
        skip: query.skip,
        take: query.limit,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          tenantId: true,
          cafeId: true,
          name: true,
          address: true,
          status: true,
          createdAt: true,
          updatedAt: true,
          tenant: { select: { id: true, name: true, slug: true, status: true } },
          cafe: { select: { id: true, name: true, status: true } },
          _count: {
            select: {
              staffMembers: true,
              purchases: true,
            },
          },
        },
      }),
      this.prisma.branch.count({ where }),
    ]);

    const branchIds = branches.map((b) => b.id);
    const purchaseStats = branchIds.length
      ? await this.prisma.purchase.groupBy({
          by: ['branchId'],
          where: { branchId: { in: branchIds }, status: PurchaseStatus.COMPLETED },
          _count: { _all: true },
          _sum: { amount: true },
        })
      : [];
    const purchaseMap = new Map(
      purchaseStats.map((r) => [
        r.branchId,
        {
          totalPurchases: r._count._all,
          totalRevenue: formatDecimal(r._sum.amount),
        },
      ]),
    );

    const data = branches.map((b) => {
      const pStat = purchaseMap.get(b.id) ?? {
        totalPurchases: 0,
        totalRevenue: '0.00',
      };
      return {
        id: b.id,
        tenantId: b.tenantId,
        cafeId: b.cafeId,
        name: b.name,
        address: b.address,
        status: b.status,
        createdAt: b.createdAt,
        updatedAt: b.updatedAt,
        tenant: b.tenant,
        cafe: b.cafe,
        statistics: {
          assignedStaffCount: b._count.staffMembers,
          totalPurchases: pStat.totalPurchases,
          totalRevenue: pStat.totalRevenue,
        },
      };
    });

    return buildPaginatedResult(data, total, query.page, query.limit);
  }

  async getBranchDetails(branchId: string) {
    const branch = await this.prisma.branch.findFirst({
      where: {
        id: branchId,
        deletedAt: null,
        tenant: { deletedAt: null },
        cafe: { deletedAt: null },
      },
      select: {
        id: true,
        tenantId: true,
        cafeId: true,
        name: true,
        address: true,
        latitude: true,
        longitude: true,
        geofenceRadius: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        tenant: { select: { id: true, name: true, slug: true, status: true } },
        cafe: { select: { id: true, name: true, status: true } },
        staffMembers: {
          select: {
            id: true,
            role: true,
            status: true,
            createdAt: true,
            user: {
              select: {
                id: true,
                fullName: true,
                email: true,
                phone: true,
                status: true,
              },
            },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!branch) {
      throw new NotFoundException('Branch not found');
    }

    const [purchaseAgg, refundAgg, confirmedVisits, redemptionsCount] =
      await Promise.all([
        this.prisma.purchase.aggregate({
          where: { branchId: branch.id, status: PurchaseStatus.COMPLETED },
          _count: { _all: true },
          _sum: { amount: true, pointsEarned: true },
        }),
        this.prisma.purchase.aggregate({
          where: { branchId: branch.id, status: PurchaseStatus.REFUNDED },
          _count: { _all: true },
          _sum: { amount: true },
        }),
        this.prisma.customerVisit.count({
          where: { branchId: branch.id, status: VisitStatus.CONFIRMED },
        }),
        this.prisma.rewardRedemption.count({
          where: { branchId: branch.id, status: RedemptionStatus.COMPLETED },
        }),
      ]);

    const managers = branch.staffMembers
      .filter((s) => s.role === TenantRole.MANAGER)
      .map((s) => ({
        memberId: s.id,
        role: s.role,
        memberStatus: s.status,
        assignedAt: s.createdAt,
        ...s.user,
      }));

    const cashiers = branch.staffMembers
      .filter((s) => s.role === TenantRole.CASHIER)
      .map((s) => ({
        memberId: s.id,
        role: s.role,
        memberStatus: s.status,
        assignedAt: s.createdAt,
        ...s.user,
      }));

    return {
      id: branch.id,
      tenantId: branch.tenantId,
      cafeId: branch.cafeId,
      name: branch.name,
      address: branch.address,
      latitude: branch.latitude,
      longitude: branch.longitude,
      geofenceRadius: branch.geofenceRadius,
      status: branch.status,
      createdAt: branch.createdAt,
      updatedAt: branch.updatedAt,
      tenant: branch.tenant,
      cafe: branch.cafe,
      assignedStaff: {
        managers,
        cashiers,
      },
      statistics: {
        totalPurchases: purchaseAgg._count._all,
        totalRevenue: formatDecimal(purchaseAgg._sum.amount),
        totalPointsEarned: purchaseAgg._sum.pointsEarned ?? 0,
        totalRefunds: refundAgg._count._all,
        totalRefundedAmount: formatDecimal(refundAgg._sum.amount),
        confirmedVisits,
        totalRedemptions: redemptionsCount,
      },
    };
  }

  async updateBranchStatus(
    branchId: string,
    dto: UpdateBranchStatusDto,
    actor: AuthenticatedUser,
    ipAddress?: string | null,
  ) {
    const existing = await this.prisma.branch.findFirst({
      where: { id: branchId, deletedAt: null },
      select: { id: true, tenantId: true, cafeId: true, name: true, status: true },
    });
    if (!existing) {
      throw new NotFoundException('Branch not found');
    }

    const action =
      dto.status === BranchStatus.ACTIVE
        ? 'PLATFORM_BRANCH_ACTIVATED'
        : 'PLATFORM_BRANCH_DEACTIVATED';

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.branch.update({
        where: { id: existing.id },
        data: { status: dto.status },
        select: {
          id: true,
          tenantId: true,
          cafeId: true,
          name: true,
          status: true,
          updatedAt: true,
        },
      });

      await this.auditService.logInTx(tx, {
        tenantId: existing.tenantId,
        actorId: actor.id,
        actorRole: PlatformRole.SUPER_ADMIN,
        action,
        entityType: 'Branch',
        entityId: updated.id,
        status: 'SUCCESS',
        metadata: {
          cafeId: existing.cafeId,
          previousStatus: existing.status,
          nextStatus: updated.status,
          reason: dto.reason?.trim() ?? null,
        },
        ipAddress,
      });

      return updated;
    });
  }

  // ==========================================================================
  // 4. Platform Audit Logs
  // ==========================================================================

  async listAuditLogs(query: ListPlatformAuditLogsQueryDto) {
    const createdAtFilter: Prisma.DateTimeFilter = {};
    if (query.from) {
      createdAtFilter.gte = new Date(query.from);
    }
    if (query.to) {
      createdAtFilter.lte = new Date(query.to);
    }

    const where: Prisma.AuditLogWhereInput = {
      ...(query.tenantId ? { tenantId: query.tenantId } : {}),
      ...(query.actorId ? { actorId: query.actorId } : {}),
      ...(query.action ? { action: query.action.trim() } : {}),
      ...(query.entityType ? { entityType: query.entityType.trim() } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.from || query.to ? { createdAt: createdAtFilter } : {}),
    };

    const [logs, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        skip: query.skip,
        take: query.limit,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          tenantId: true,
          actorId: true,
          actorRole: true,
          action: true,
          entityType: true,
          entityId: true,
          status: true,
          metadata: true,
          ipAddress: true,
          createdAt: true,
          actor: {
            select: {
              id: true,
              fullName: true,
              email: true,
              platformRole: true,
            },
          },
          tenant: {
            select: {
              id: true,
              name: true,
              slug: true,
              status: true,
            },
          },
        },
      }),
      this.prisma.auditLog.count({ where }),
    ]);

    return buildPaginatedResult(logs, total, query.page, query.limit);
  }
}
