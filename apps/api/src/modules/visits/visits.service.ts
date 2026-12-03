import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  BranchStatus,
  MembershipStatus,
  PlatformRole,
  Prisma,
  TenantMemberStatus,
  TenantRole,
  VisitEventType,
  VisitSource,
  VisitStatus,
} from '@prisma/client';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { buildPaginatedResult } from '../../common/dto/pagination.dto';
import { StaffAuthorizationService } from '../../common/services/staff-authorization.service';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { QrService } from '../qr/qr.service';
import {
  CafeVisitStatsQueryDto,
  CancelVisitDto,
  ConfirmVisitDto,
  ListVisitsQueryDto,
  StartVisitDto,
} from './dto/visit.dto';

export function canTransitionVisitStatus(
  from: VisitStatus,
  to: VisitStatus,
): boolean {
  if (from === VisitStatus.PENDING_CONFIRMATION) {
    return (
      to === VisitStatus.CONFIRMED ||
      to === VisitStatus.EXPIRED ||
      to === VisitStatus.CANCELLED
    );
  }
  return false;
}

@Injectable()
export class VisitsService {
  private readonly pendingTtlSeconds: number;
  private readonly cooldownMinutes: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly staffAuth: StaffAuthorizationService,
    private readonly qrService: QrService,
    private readonly auditService: AuditService,
  ) {
    this.pendingTtlSeconds = Number(
      this.configService.get('VISIT_PENDING_TTL_SECONDS', 900),
    );
    this.cooldownMinutes = Number(
      this.configService.get('VISIT_COOLDOWN_MINUTES', 30),
    );
  }

  async startVisit(customer: AuthenticatedUser, dto: StartVisitDto) {
    const { branch, cafe, tenant } =
      await this.qrService.resolveBranchQrOrThrow(dto.branchQrCode);

    // Verify customer eligibility at this cafe
    const membership = await this.prisma.membership.findUnique({
      where: {
        cafeId_customerId: {
          cafeId: cafe.id,
          customerId: customer.id,
        },
      },
      select: { id: true, status: true },
    });

    if (membership && membership.status !== MembershipStatus.ACTIVE) {
      throw new ForbiddenException(
        'Your membership at this cafe is not active',
      );
    }

    const now = new Date();

    // Expire any stale pending visits for this customer at this branch
    const stalePending = await this.prisma.customerVisit.findMany({
      where: {
        customerId: customer.id,
        branchId: branch.id,
        status: VisitStatus.PENDING_CONFIRMATION,
        expiresAt: { lte: now },
      },
      select: { id: true },
    });

    if (stalePending.length > 0) {
      await this.prisma.$transaction(async (tx) => {
        for (const item of stalePending) {
          const updated = await tx.customerVisit.updateMany({
            where: { id: item.id, status: VisitStatus.PENDING_CONFIRMATION },
            data: { status: VisitStatus.EXPIRED },
          });
          if (updated.count === 1) {
            await tx.visitEvent.create({
              data: {
                visitId: item.id,
                tenantId: tenant.id,
                actorId: customer.id,
                eventType: VisitEventType.EXPIRED,
                metadata: { reason: 'Auto-expired before new visit initiation' },
              },
            });
          }
        }
      });
    }

    // Enforce visit cooldown policy for recent confirmed visits at the same branch
    if (this.cooldownMinutes > 0) {
      const cooldownSince = new Date(
        now.getTime() - this.cooldownMinutes * 60 * 1000,
      );
      const recentConfirmed = await this.prisma.customerVisit.findFirst({
        where: {
          customerId: customer.id,
          branchId: branch.id,
          status: VisitStatus.CONFIRMED,
          confirmedAt: { gte: cooldownSince },
        },
        orderBy: { confirmedAt: 'desc' },
        select: { id: true, confirmedAt: true },
      });

      if (recentConfirmed) {
        throw new ConflictException(
          `Visit cooldown active (${this.cooldownMinutes} minutes). Please wait before starting another visit at this branch.`,
        );
      }
    }

    const expiresAt = new Date(now.getTime() + this.pendingTtlSeconds * 1000);

    try {
      const visit = await this.prisma.$transaction(async (tx) => {
        const created = await tx.customerVisit.create({
          data: {
            tenantId: tenant.id,
            cafeId: cafe.id,
            branchId: branch.id,
            customerId: customer.id,
            membershipId: membership?.id ?? null,
            status: VisitStatus.PENDING_CONFIRMATION,
            source: VisitSource.BRANCH_QR_SCAN,
            initiatedAt: now,
            expiresAt,
          },
          include: {
            cafe: { select: { id: true, name: true } },
            branch: { select: { id: true, name: true } },
          },
        });

        await tx.visitEvent.create({
          data: {
            visitId: created.id,
            tenantId: tenant.id,
            actorId: customer.id,
            eventType: VisitEventType.INITIATED,
            metadata: { source: VisitSource.BRANCH_QR_SCAN },
          },
        });

        return created;
      });

      await this.auditService.log({
        tenantId: tenant.id,
        actorId: customer.id,
        action: 'VISIT_INITIATED',
        entityType: 'CustomerVisit',
        entityId: visit.id,
        metadata: { cafeId: cafe.id, branchId: branch.id },
      });

      return visit;
    } catch (error) {
      // Partial unique index customer_visits_one_pending_per_branch catches duplicates atomically
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'You already have an active pending visit at this branch',
        );
      }
      throw error;
    }
  }

  async confirmVisit(
    tenantId: string,
    cashier: AuthenticatedUser,
    staffRole: TenantRole | 'SUPER_ADMIN',
    staffBranchId: string | null | undefined,
    dto: ConfirmVisitDto,
  ) {
    // 1 & 2. Enforce tenant, active branch/cafe, and strict staff branch scope (AUD-006)
    const branch = await this.staffAuth.assertBranchAccess(
      cashier,
      tenantId,
      staffRole,
      staffBranchId,
      dto.branchId,
      { requireActive: true },
    );

    // 3. Resolve customer static QR
    const customer = await this.qrService.resolveCustomerByQrOrThrow(
      dto.customerQrCode,
    );

    const now = new Date();

    // 4. Atomic confirmation inside Prisma transaction
    const confirmedVisit = await this.prisma.$transaction(async (tx) => {
      const pending = await tx.customerVisit.findFirst({
        where: {
          tenantId,
          branchId: branch.id,
          customerId: customer.id,
          status: VisitStatus.PENDING_CONFIRMATION,
        },
        orderBy: { initiatedAt: 'desc' },
      });

      if (!pending) {
        throw new NotFoundException(
          'No valid pending visit found for this customer at this branch. Customer must scan the branch QR first.',
        );
      }

      if (pending.expiresAt <= now) {
        const expiredUpdate = await tx.customerVisit.updateMany({
          where: {
            id: pending.id,
            status: VisitStatus.PENDING_CONFIRMATION,
          },
          data: { status: VisitStatus.EXPIRED },
        });
        if (expiredUpdate.count === 1) {
          await tx.visitEvent.create({
            data: {
              visitId: pending.id,
              tenantId,
              actorId: cashier.id,
              eventType: VisitEventType.EXPIRED,
              metadata: { reason: 'Expired prior to cashier confirmation' },
            },
          });
        }
        throw new BadRequestException(
          'Pending visit has expired. Please ask the customer to scan the branch QR again.',
        );
      }

      // Atomic conditional update prevents concurrent double-confirmation
      const updated = await tx.customerVisit.updateMany({
        where: {
          id: pending.id,
          status: VisitStatus.PENDING_CONFIRMATION,
          expiresAt: { gt: now },
        },
        data: {
          status: VisitStatus.CONFIRMED,
          confirmedAt: now,
          confirmedByCashierId: cashier.id,
        },
      });

      if (updated.count !== 1) {
        throw new ConflictException(
          'Visit was already confirmed or is no longer pending',
        );
      }

      await tx.visitEvent.create({
        data: {
          visitId: pending.id,
          tenantId,
          actorId: cashier.id,
          eventType: VisitEventType.CONFIRMED,
          metadata: { branchId: branch.id, cashierId: cashier.id },
        },
      });

      return tx.customerVisit.findUniqueOrThrow({
        where: { id: pending.id },
        include: {
          customer: { select: { id: true, fullName: true } },
          branch: { select: { id: true, name: true } },
          cafe: { select: { id: true, name: true } },
        },
      });
    });

    await this.auditService.log({
      tenantId,
      actorId: cashier.id,
      action: 'VISIT_CONFIRMED',
      entityType: 'CustomerVisit',
      entityId: confirmedVisit.id,
      metadata: {
        customerId: customer.id,
        branchId: branch.id,
        cafeId: branch.cafeId,
      },
    });

    return confirmedVisit;
  }

  async cancelVisit(
    visitId: string,
    actor: AuthenticatedUser,
    dto: CancelVisitDto,
    headerTenantId?: string,
  ) {
    const visit = await this.prisma.customerVisit.findUnique({
      where: { id: visitId },
    });

    if (!visit) {
      throw new NotFoundException('Visit not found');
    }

    const isOwnerCustomer = visit.customerId === actor.id;
    let isAuthorizedStaff = actor.platformRole === PlatformRole.SUPER_ADMIN;

    if (!isOwnerCustomer && !isAuthorizedStaff && headerTenantId === visit.tenantId) {
      // AUD-006 & AUD-007: Verify active tenant, active staff membership, role, and branch scope
      const staff = await this.staffAuth.resolveActiveStaffForTenant(
        actor,
        visit.tenantId,
      );
      if (
        staff &&
        (staff.role === 'SUPER_ADMIN' ||
          staff.role === TenantRole.OWNER ||
          staff.role === TenantRole.MANAGER)
      ) {
        await this.staffAuth.assertBranchAccess(
          actor,
          visit.tenantId,
          staff.role,
          staff.branchId,
          visit.branchId,
          { requireActive: false },
        );
        isAuthorizedStaff = true;
      }
    }

    if (!isOwnerCustomer && !isAuthorizedStaff) {
      throw new ForbiddenException('You are not authorized to cancel this visit');
    }

    if (!canTransitionVisitStatus(visit.status, VisitStatus.CANCELLED)) {
      throw new ConflictException(
        `Cannot cancel a visit with status ${visit.status}`,
      );
    }

    const now = new Date();
    const cancelled = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.customerVisit.updateMany({
        where: {
          id: visit.id,
          status: VisitStatus.PENDING_CONFIRMATION,
        },
        data: {
          status: VisitStatus.CANCELLED,
          cancelledAt: now,
          cancelledById: actor.id,
          cancelReason: dto.reason?.trim() ?? null,
        },
      });

      if (updated.count !== 1) {
        throw new ConflictException('Visit is no longer eligible for cancellation');
      }

      await tx.visitEvent.create({
        data: {
          visitId: visit.id,
          tenantId: visit.tenantId,
          actorId: actor.id,
          eventType: VisitEventType.CANCELLED,
          metadata: { reason: dto.reason?.trim() ?? null },
        },
      });

      return tx.customerVisit.findUniqueOrThrow({ where: { id: visit.id } });
    });

    await this.auditService.log({
      tenantId: visit.tenantId,
      actorId: actor.id,
      action: 'VISIT_CANCELLED',
      entityType: 'CustomerVisit',
      entityId: visit.id,
      metadata: { reason: dto.reason ?? null },
    });

    return cancelled;
  }

  async listMyVisits(customerId: string, query: ListVisitsQueryDto) {
    const where: Prisma.CustomerVisitWhereInput = {
      customerId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.branchId ? { branchId: query.branchId } : {}),
      ...(query.from || query.to
        ? {
            initiatedAt: {
              ...(query.from ? { gte: new Date(query.from) } : {}),
              ...(query.to ? { lte: new Date(query.to) } : {}),
            },
          }
        : {}),
    };

    const [items, total, totalInitiated, confirmedByCafe, lastConfirmed] =
      await Promise.all([
        this.prisma.customerVisit.findMany({
          where,
          skip: query.skip,
          take: query.limit,
          orderBy: { initiatedAt: 'desc' },
          include: {
            cafe: { select: { id: true, name: true, logoUrl: true } },
            branch: { select: { id: true, name: true } },
          },
        }),
        this.prisma.customerVisit.count({ where }),
        this.prisma.customerVisit.count({ where: { customerId } }),
        this.prisma.customerVisit.groupBy({
          by: ['cafeId'],
          where: { customerId, status: VisitStatus.CONFIRMED },
          _count: { _all: true },
          orderBy: { _count: { cafeId: 'desc' } },
        }),
        this.prisma.customerVisit.findFirst({
          where: { customerId, status: VisitStatus.CONFIRMED },
          orderBy: { confirmedAt: 'desc' },
          select: { confirmedAt: true, cafeId: true, branchId: true },
        }),
      ]);

    const totalConfirmed = confirmedByCafe.reduce(
      (sum, row) => sum + row._count._all,
      0,
    );

    let mostFrequentlyVisitedCafe: {
      cafeId: string;
      cafeName: string;
      confirmedVisits: number;
    } | null = null;

    if (confirmedByCafe.length > 0) {
      const top = confirmedByCafe[0];
      const topCafe = await this.prisma.cafe.findUnique({
        where: { id: top.cafeId },
        select: { id: true, name: true },
      });
      if (topCafe) {
        mostFrequentlyVisitedCafe = {
          cafeId: topCafe.id,
          cafeName: topCafe.name,
          confirmedVisits: top._count._all,
        };
      }
    }

    return {
      ...buildPaginatedResult(items, total, query.page, query.limit),
      summary: {
        totalInitiatedVisits: totalInitiated,
        totalConfirmedVisits: totalConfirmed,
        uniqueCafesVisited: confirmedByCafe.length,
        lastVisitAt: lastConfirmed?.confirmedAt ?? null,
        mostFrequentlyVisitedCafe,
      },
    };
  }

  async listCafeVisits(
    tenantId: string,
    actor: AuthenticatedUser,
    staffRole: TenantRole | 'SUPER_ADMIN',
    staffBranchId: string | null | undefined,
    cafeId: string,
    query: ListVisitsQueryDto,
  ) {
    await this.staffAuth.assertCafeAccess(
      actor,
      tenantId,
      staffRole,
      staffBranchId,
      cafeId,
    );

    const effectiveBranchId =
      staffRole === TenantRole.CASHIER ||
      (staffRole === TenantRole.MANAGER && staffBranchId)
        ? staffBranchId!
        : query.branchId;

    const where: Prisma.CustomerVisitWhereInput = {
      tenantId,
      cafeId,
      ...(query.status ? { status: query.status } : {}),
      ...(effectiveBranchId ? { branchId: effectiveBranchId } : {}),
      ...(query.from || query.to
        ? {
            initiatedAt: {
              ...(query.from ? { gte: new Date(query.from) } : {}),
              ...(query.to ? { lte: new Date(query.to) } : {}),
            },
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.customerVisit.findMany({
        where,
        skip: query.skip,
        take: query.limit,
        orderBy: { initiatedAt: 'desc' },
        include: {
          customer: { select: { id: true, fullName: true } },
          branch: { select: { id: true, name: true } },
          confirmedByCashier: { select: { id: true, fullName: true } },
        },
      }),
      this.prisma.customerVisit.count({ where }),
    ]);

    return buildPaginatedResult(items, total, query.page, query.limit);
  }

  async getCafeVisitStatistics(
    tenantId: string,
    actor: AuthenticatedUser,
    staffRole: TenantRole | 'SUPER_ADMIN',
    staffBranchId: string | null | undefined,
    cafeId: string,
    query: CafeVisitStatsQueryDto,
  ) {
    await this.staffAuth.assertCafeAccess(
      actor,
      tenantId,
      staffRole,
      staffBranchId,
      cafeId,
    );

    const scopedBranchId =
      staffRole === TenantRole.MANAGER && staffBranchId
        ? staffBranchId
        : undefined;

    const cafe = await this.prisma.cafe.findFirst({
      where: { id: cafeId, tenantId, deletedAt: null },
      include: {
        branches: {
          where: {
            deletedAt: null,
            ...(scopedBranchId ? { id: scopedBranchId } : {}),
          },
          select: { id: true, name: true },
        },
      },
    });

    if (!cafe) {
      throw new NotFoundException('Cafe not found');
    }

    const visitScope = {
      tenantId,
      cafeId,
      ...(scopedBranchId ? { branchId: scopedBranchId } : {}),
    };

    const now = new Date();
    const startOfDay = new Date(now);
    startOfDay.setUTCHours(0, 0, 0, 0);

    const startOfWeek = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const startOfMonth = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const inactiveCutoff = new Date(
      now.getTime() - query.inactiveDays * 24 * 60 * 60 * 1000,
    );

    const [
      totalInitiatedVisits,
      totalConfirmedVisits,
      uniqueCustomerGroups,
      branchInitiatedGroups,
      branchConfirmedGroups,
      confirmedToday,
      confirmedThisWeek,
      confirmedThisMonth,
      cafeMembers,
      recentlyActiveGroups,
    ] = await Promise.all([
      this.prisma.customerVisit.count({ where: visitScope }),
      this.prisma.customerVisit.count({
        where: { ...visitScope, status: VisitStatus.CONFIRMED },
      }),
      this.prisma.customerVisit.groupBy({
        by: ['customerId'],
        where: { ...visitScope, status: VisitStatus.CONFIRMED },
      }),
      this.prisma.customerVisit.groupBy({
        by: ['branchId'],
        where: visitScope,
        _count: { _all: true },
      }),
      this.prisma.customerVisit.groupBy({
        by: ['branchId'],
        where: { ...visitScope, status: VisitStatus.CONFIRMED },
        _count: { _all: true },
      }),
      this.prisma.customerVisit.count({
        where: {
          ...visitScope,
          status: VisitStatus.CONFIRMED,
          confirmedAt: { gte: startOfDay },
        },
      }),
      this.prisma.customerVisit.count({
        where: {
          ...visitScope,
          status: VisitStatus.CONFIRMED,
          confirmedAt: { gte: startOfWeek },
        },
      }),
      this.prisma.customerVisit.count({
        where: {
          ...visitScope,
          status: VisitStatus.CONFIRMED,
          confirmedAt: { gte: startOfMonth },
        },
      }),
      this.prisma.membership.findMany({
        where: {
          tenantId,
          cafeId,
          status: MembershipStatus.ACTIVE,
          ...(scopedBranchId ? { branchId: scopedBranchId } : {}),
        },
        select: { customerId: true },
      }),
      this.prisma.customerVisit.groupBy({
        by: ['customerId'],
        where: {
          ...visitScope,
          status: VisitStatus.CONFIRMED,
          confirmedAt: { gte: inactiveCutoff },
        },
      }),
    ]);

    const initiatedMap = new Map(
      branchInitiatedGroups.map((g) => [g.branchId, g._count._all]),
    );
    const confirmedMap = new Map(
      branchConfirmedGroups.map((g) => [g.branchId, g._count._all]),
    );

    const recentlyActiveSet = new Set(
      recentlyActiveGroups.map((g) => g.customerId),
    );
    const knownCustomerSet = new Set([
      ...cafeMembers.map((m) => m.customerId),
      ...uniqueCustomerGroups.map((g) => g.customerId),
    ]);
    let inactiveCustomersCount = 0;
    for (const cid of knownCustomerSet) {
      if (!recentlyActiveSet.has(cid)) {
        inactiveCustomersCount++;
      }
    }

    return {
      cafeId: cafe.id,
      cafeName: cafe.name,
      totalInitiatedVisits,
      totalConfirmedVisits,
      uniqueCustomers: uniqueCustomerGroups.length,
      visitsByBranch: cafe.branches.map((b) => ({
        branchId: b.id,
        branchName: b.name,
        initiatedVisits: initiatedMap.get(b.id) ?? 0,
        confirmedVisits: confirmedMap.get(b.id) ?? 0,
      })),
      activityByPeriod: {
        day: confirmedToday,
        week: confirmedThisWeek,
        month: confirmedThisMonth,
      },
      inactiveCustomers: {
        inactiveDays: query.inactiveDays,
        count: inactiveCustomersCount,
      },
    };
  }

  async getPlatformAggregateStatistics() {
    const now = new Date();
    const startOfDay = new Date(now);
    startOfDay.setUTCHours(0, 0, 0, 0);
    const startOfWeek = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const startOfMonth = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    const [
      totalInitiatedVisits,
      totalConfirmedVisits,
      uniqueCustomerGroups,
      confirmedByCafe,
      initiatedByCafe,
      confirmedToday,
      confirmedThisWeek,
      confirmedThisMonth,
    ] = await Promise.all([
      this.prisma.customerVisit.count(),
      this.prisma.customerVisit.count({
        where: { status: VisitStatus.CONFIRMED },
      }),
      this.prisma.customerVisit.groupBy({
        by: ['customerId'],
        where: { status: VisitStatus.CONFIRMED },
      }),
      this.prisma.customerVisit.groupBy({
        by: ['cafeId'],
        where: { status: VisitStatus.CONFIRMED },
        _count: { _all: true },
        orderBy: { _count: { cafeId: 'desc' } },
        take: 50,
      }),
      this.prisma.customerVisit.groupBy({
        by: ['cafeId'],
        _count: { _all: true },
      }),
      this.prisma.customerVisit.count({
        where: {
          status: VisitStatus.CONFIRMED,
          confirmedAt: { gte: startOfDay },
        },
      }),
      this.prisma.customerVisit.count({
        where: {
          status: VisitStatus.CONFIRMED,
          confirmedAt: { gte: startOfWeek },
        },
      }),
      this.prisma.customerVisit.count({
        where: {
          status: VisitStatus.CONFIRMED,
          confirmedAt: { gte: startOfMonth },
        },
      }),
    ]);

    const cafeIds = Array.from(
      new Set([
        ...confirmedByCafe.map((c) => c.cafeId),
        ...initiatedByCafe.map((c) => c.cafeId),
      ]),
    );

    const cafes = cafeIds.length
      ? await this.prisma.cafe.findMany({
          where: { id: { in: cafeIds } },
          select: { id: true, name: true, tenantId: true },
        })
      : [];
    const cafeMap = new Map(cafes.map((c) => [c.id, c]));
    const initiatedMap = new Map(
      initiatedByCafe.map((c) => [c.cafeId, c._count._all]),
    );

    return {
      totalInitiatedVisits,
      totalConfirmedVisits,
      uniqueCustomers: uniqueCustomerGroups.length,
      activeCafesWithConfirmedVisits: confirmedByCafe.length,
      visitsByCafe: confirmedByCafe.map((c) => {
        const info = cafeMap.get(c.cafeId);
        return {
          cafeId: c.cafeId,
          cafeName: info?.name ?? 'Unknown',
          tenantId: info?.tenantId ?? null,
          confirmedVisits: c._count._all,
          initiatedVisits: initiatedMap.get(c.cafeId) ?? c._count._all,
        };
      }),
      activityByPeriod: {
        day: confirmedToday,
        week: confirmedThisWeek,
        month: confirmedThisMonth,
      },
    };
  }
}
