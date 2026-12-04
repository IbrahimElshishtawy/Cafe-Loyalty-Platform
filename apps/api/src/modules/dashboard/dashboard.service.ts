import { Injectable } from '@nestjs/common';
import {
  LoyaltyProgramStatus,
  LoyaltyTransactionType,
  Prisma,
  PurchaseStatus,
  RedemptionStatus,
  RewardStatus,
  TenantRole,
  VisitStatus,
} from '@prisma/client';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { buildPaginatedResult } from '../../common/dto/pagination.dto';
import { AuthorizationPolicyService } from '../../common/services/authorization-policy.service';
import {
  ResolvedDateRange,
  resolveAnalyticsDateRange,
} from '../../common/utilities/date-range.util';
import { PrismaService } from '../../database/prisma.service';
import {
  ManagerActivityQueryDto,
  ManagerAnalyticsQueryDto,
  ManagerDashboardQueryDto,
  OwnerActivityQueryDto,
  OwnerAnalyticsQueryDto,
  OwnerBranchDetailQueryDto,
  OwnerBranchesQueryDto,
  OwnerOverviewQueryDto,
} from './dto/dashboard.dto';

function formatDecimal(
  value: Prisma.Decimal | number | string | null | undefined,
): string {
  if (value === null || value === undefined) return '0.00';
  if (value instanceof Prisma.Decimal) return value.toFixed(2);
  return Number(value).toFixed(2);
}

interface PurchaseTrendRow {
  bucket: string;
  completed_count: bigint;
  refunded_count: bigint;
  revenue: Prisma.Decimal | string | null;
  refunded_amount: Prisma.Decimal | string | null;
  points_earned: bigint | null;
}

interface CustomerGrowthRow {
  bucket: string;
  new_customers: bigint;
}

interface PointsTrendRow {
  bucket: string;
  points_earned: bigint;
  points_redeemed: bigint;
  points_expired: bigint;
  points_refunded: bigint;
}

interface RedemptionTrendRow {
  bucket: string;
  redemptions_count: bigint;
  points_spent: bigint;
}

@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authPolicy: AuthorizationPolicyService,
  ) {}

  // ==========================================================================
  // 1. Cafe Owner Overview
  // ==========================================================================

  async getOwnerOverview(tenantId: string, query: OwnerOverviewQueryDto) {
    const scope = await this.authPolicy.resolveOwnerScope(tenantId, {
      cafeId: query.cafeId,
    });

    const cafeFilter = scope.cafeId ? { cafeId: scope.cafeId } : {};

    const [
      totalCafes,
      totalBranches,
      totalCustomers,
      activeLoyaltyPrograms,
      totalActiveRewards,
      pointsIssuedAgg,
      pointsRedeemedAgg,
      purchasesAgg,
      refundsAgg,
      recentAuditLogs,
      recentPurchases,
    ] = await Promise.all([
      this.prisma.cafe.count({
        where: {
          tenantId,
          deletedAt: null,
          ...(scope.cafeId ? { id: scope.cafeId } : {}),
        },
      }),
      this.prisma.branch.count({
        where: { tenantId, deletedAt: null, ...cafeFilter },
      }),
      this.prisma.membership.count({
        where: { tenantId, ...cafeFilter },
      }),
      this.prisma.loyaltyProgram.count({
        where: {
          tenantId,
          status: LoyaltyProgramStatus.ACTIVE,
          ...cafeFilter,
        },
      }),
      this.prisma.reward.count({
        where: {
          tenantId,
          deletedAt: null,
          status: RewardStatus.ACTIVE,
          ...cafeFilter,
        },
      }),
      this.prisma.loyaltyTransaction.aggregate({
        where: {
          tenantId,
          transactionType: LoyaltyTransactionType.EARN,
          ...cafeFilter,
        },
        _sum: { points: true },
      }),
      this.prisma.loyaltyTransaction.aggregate({
        where: {
          tenantId,
          transactionType: LoyaltyTransactionType.REDEEM,
          ...cafeFilter,
        },
        _sum: { points: true },
      }),
      this.prisma.purchase.aggregate({
        where: {
          tenantId,
          status: PurchaseStatus.COMPLETED,
          ...cafeFilter,
        },
        _count: { _all: true },
        _sum: { amount: true },
      }),
      this.prisma.purchase.aggregate({
        where: {
          tenantId,
          status: PurchaseStatus.REFUNDED,
          ...cafeFilter,
        },
        _count: { _all: true },
        _sum: { amount: true },
      }),
      this.prisma.auditLog.findMany({
        where: { tenantId },
        take: 10,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          action: true,
          entityType: true,
          entityId: true,
          actorRole: true,
          status: true,
          createdAt: true,
          actor: { select: { id: true, fullName: true } },
        },
      }),
      this.prisma.purchase.findMany({
        where: { tenantId, ...cafeFilter },
        take: 10,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          cafeId: true,
          branchId: true,
          amount: true,
          currency: true,
          pointsEarned: true,
          status: true,
          createdAt: true,
          branch: { select: { id: true, name: true } },
          customer: { select: { id: true, fullName: true } },
        },
      }),
    ]);

    return {
      scope: {
        tenantId,
        cafeId: scope.cafeId ?? null,
      },
      metrics: {
        totalCafes,
        totalBranches,
        totalCustomers,
        activeLoyaltyPrograms,
        totalPointsIssued: pointsIssuedAgg._sum.points ?? 0,
        totalPointsRedeemed: Math.abs(pointsRedeemedAgg._sum.points ?? 0),
        totalActiveRewards,
        totalPurchases: purchasesAgg._count._all,
        totalRevenue: formatDecimal(purchasesAgg._sum.amount),
        totalRefunds: refundsAgg._count._all,
        totalRefundedAmount: formatDecimal(refundsAgg._sum.amount),
      },
      recentActivity: recentAuditLogs,
      recentPurchases: recentPurchases.map((p) => ({
        ...p,
        amount: formatDecimal(p.amount),
      })),
    };
  }

  // ==========================================================================
  // 2. Cafe Owner Analytics
  // ==========================================================================

  async getOwnerAnalytics(tenantId: string, query: OwnerAnalyticsQueryDto) {
    const scope = await this.authPolicy.resolveOwnerScope(tenantId, {
      cafeId: query.cafeId,
      branchId: query.branchId,
    });
    const range = resolveAnalyticsDateRange({
      period: query.period,
      from: query.from,
      to: query.to,
      timezone: query.timezone,
    });

    const core = await this.computeScopedAnalytics(
      {
        tenantId: scope.tenantId,
        cafeId: scope.cafeId,
        branchId: scope.branchId,
      },
      range,
    );

    const [branchPerformance, loyaltyProgramPerformance] = await Promise.all([
      this.computeBranchPerformance(
        scope.tenantId,
        range,
        scope.cafeId,
        scope.branchId,
      ),
      this.computeLoyaltyProgramPerformance(
        scope.tenantId,
        range,
        scope.cafeId,
        scope.branchId,
      ),
    ]);

    return {
      scope: {
        tenantId: scope.tenantId,
        cafeId: scope.cafeId ?? null,
        branchId: scope.branchId ?? null,
      },
      range: {
        period: range.period,
        granularity: range.granularity,
        timezone: range.timezone,
        fromDate: range.fromDate,
        toDate: range.toDate,
        startUtc: range.startUtc.toISOString(),
        endUtc: range.endUtc.toISOString(),
      },
      ...core,
      branchPerformance,
      loyaltyProgramPerformance,
    };
  }

  // ==========================================================================
  // 3. Cafe Owner Branch Dashboard
  // ==========================================================================

  async getOwnerBranches(tenantId: string, query: OwnerBranchesQueryDto) {
    const scope = await this.authPolicy.resolveOwnerScope(tenantId, {
      cafeId: query.cafeId,
    });

    const hasDateFilter = Boolean(query.period || query.from || query.to);
    const range = hasDateFilter
      ? resolveAnalyticsDateRange({
          period: query.period,
          from: query.from,
          to: query.to,
          timezone: query.timezone,
        })
      : null;

    const where: Prisma.BranchWhereInput = {
      tenantId,
      deletedAt: null,
      ...(scope.cafeId ? { cafeId: scope.cafeId } : {}),
    };

    const [branches, total] = await Promise.all([
      this.prisma.branch.findMany({
        where,
        skip: query.skip,
        take: query.limit,
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          cafeId: true,
          name: true,
          address: true,
          status: true,
          createdAt: true,
          cafe: { select: { id: true, name: true, status: true } },
        },
      }),
      this.prisma.branch.count({ where }),
    ]);

    const branchIds = branches.map((b) => b.id);
    if (branchIds.length === 0) {
      return buildPaginatedResult([], total, query.page, query.limit);
    }

    const dateWhereCreated = range
      ? { createdAt: { gte: range.startUtc, lt: range.endUtc } }
      : {};
    const dateWhereRedeemed = range
      ? { redeemedAt: { gte: range.startUtc, lt: range.endUtc } }
      : {};
    const dateWhereConfirmed = range
      ? { confirmedAt: { gte: range.startUtc, lt: range.endUtc } }
      : {};

    const [
      completedByBranch,
      refundedByBranch,
      visitsByBranch,
      redemptionsByBranch,
      staffByBranch,
      cashierPerfByBranch,
    ] = await Promise.all([
      this.prisma.purchase.groupBy({
        by: ['branchId'],
        where: {
          tenantId,
          branchId: { in: branchIds },
          status: PurchaseStatus.COMPLETED,
          ...dateWhereCreated,
        },
        _count: { _all: true },
        _sum: { amount: true, pointsEarned: true },
      }),
      this.prisma.purchase.groupBy({
        by: ['branchId'],
        where: {
          tenantId,
          branchId: { in: branchIds },
          status: PurchaseStatus.REFUNDED,
          ...dateWhereCreated,
        },
        _count: { _all: true },
        _sum: { amount: true },
      }),
      this.prisma.customerVisit.groupBy({
        by: ['branchId'],
        where: {
          tenantId,
          branchId: { in: branchIds },
          status: VisitStatus.CONFIRMED,
          ...dateWhereConfirmed,
        },
        _count: { _all: true },
      }),
      this.prisma.rewardRedemption.groupBy({
        by: ['branchId'],
        where: {
          tenantId,
          branchId: { in: branchIds },
          status: RedemptionStatus.COMPLETED,
          ...dateWhereRedeemed,
        },
        _count: { _all: true },
        _sum: { pointsSpent: true },
      }),
      this.prisma.tenantMember.findMany({
        where: { tenantId, branchId: { in: branchIds } },
        select: {
          id: true,
          branchId: true,
          role: true,
          status: true,
          user: { select: { id: true, fullName: true } },
        },
      }),
      this.prisma.purchase.groupBy({
        by: ['branchId', 'cashierId'],
        where: {
          tenantId,
          branchId: { in: branchIds },
          status: PurchaseStatus.COMPLETED,
          ...dateWhereCreated,
        },
        _count: { _all: true },
        _sum: { amount: true },
      }),
    ]);

    const completedMap = new Map(completedByBranch.map((r) => [r.branchId, r]));
    const refundedMap = new Map(refundedByBranch.map((r) => [r.branchId, r]));
    const visitsMap = new Map(visitsByBranch.map((r) => [r.branchId, r._count._all]));
    const redemptionsMap = new Map(
      redemptionsByBranch
        .filter((r): r is typeof r & { branchId: string } => Boolean(r.branchId))
        .map((r) => [r.branchId, r]),
    );

    const cashierPerfMap = new Map<
      string,
      Map<string, { purchasesCount: number; revenue: string }>
    >();
    for (const row of cashierPerfByBranch) {
      let byCashier = cashierPerfMap.get(row.branchId);
      if (!byCashier) {
        byCashier = new Map();
        cashierPerfMap.set(row.branchId, byCashier);
      }
      byCashier.set(row.cashierId, {
        purchasesCount: row._count._all,
        revenue: formatDecimal(row._sum.amount),
      });
    }

    const data = branches.map((b) => {
      const comp = completedMap.get(b.id);
      const ref = refundedMap.get(b.id);
      const red = redemptionsMap.get(b.id);
      const branchStaff = staffByBranch.filter((s) => s.branchId === b.id);
      const perf = cashierPerfMap.get(b.id);

      return {
        id: b.id,
        cafeId: b.cafeId,
        cafe: b.cafe,
        name: b.name,
        address: b.address,
        status: b.status,
        createdAt: b.createdAt,
        statistics: {
          totalPurchases: comp?._count._all ?? 0,
          totalRevenue: formatDecimal(comp?._sum.amount),
          totalPointsEarned: comp?._sum.pointsEarned ?? 0,
          totalRefunds: ref?._count._all ?? 0,
          totalRefundedAmount: formatDecimal(ref?._sum.amount),
          confirmedVisits: visitsMap.get(b.id) ?? 0,
          totalRedemptions: red?._count._all ?? 0,
          totalPointsRedeemedAtBranch: red?._sum.pointsSpent ?? 0,
        },
        staffPerformance: branchStaff.map((s) => ({
          memberId: s.id,
          userId: s.user.id,
          fullName: s.user.fullName,
          role: s.role,
          status: s.status,
          purchasesProcessed: perf?.get(s.user.id)?.purchasesCount ?? 0,
          revenueProcessed: perf?.get(s.user.id)?.revenue ?? '0.00',
        })),
      };
    });

    return buildPaginatedResult(data, total, query.page, query.limit);
  }

  async getOwnerBranchDetail(
    tenantId: string,
    branchId: string,
    query: OwnerBranchDetailQueryDto,
  ) {
    const scope = await this.authPolicy.resolveOwnerScope(tenantId, { branchId });
    const hasDateFilter = Boolean(query.period || query.from || query.to);
    const range = hasDateFilter
      ? resolveAnalyticsDateRange({
          period: query.period,
          from: query.from,
          to: query.to,
          timezone: query.timezone,
        })
      : null;

    const branch = await this.prisma.branch.findFirstOrThrow({
      where: { id: scope.branchId!, tenantId, deletedAt: null },
      select: {
        id: true,
        cafeId: true,
        name: true,
        address: true,
        status: true,
        createdAt: true,
        cafe: { select: { id: true, name: true, status: true } },
      },
    });

    const dateWhereCreated = range
      ? { createdAt: { gte: range.startUtc, lt: range.endUtc } }
      : {};
    const dateWhereRedeemed = range
      ? { redeemedAt: { gte: range.startUtc, lt: range.endUtc } }
      : {};
    const dateWhereConfirmed = range
      ? { confirmedAt: { gte: range.startUtc, lt: range.endUtc } }
      : {};

    const [
      completedAgg,
      refundAgg,
      confirmedVisits,
      redemptionsAgg,
      recentPurchases,
      cashierPerformance,
    ] = await Promise.all([
      this.prisma.purchase.aggregate({
        where: {
          tenantId,
          branchId: branch.id,
          status: PurchaseStatus.COMPLETED,
          ...dateWhereCreated,
        },
        _count: { _all: true },
        _sum: { amount: true, pointsEarned: true },
      }),
      this.prisma.purchase.aggregate({
        where: {
          tenantId,
          branchId: branch.id,
          status: PurchaseStatus.REFUNDED,
          ...dateWhereCreated,
        },
        _count: { _all: true },
        _sum: { amount: true },
      }),
      this.prisma.customerVisit.count({
        where: {
          tenantId,
          branchId: branch.id,
          status: VisitStatus.CONFIRMED,
          ...dateWhereConfirmed,
        },
      }),
      this.prisma.rewardRedemption.aggregate({
        where: {
          tenantId,
          branchId: branch.id,
          status: RedemptionStatus.COMPLETED,
          ...dateWhereRedeemed,
        },
        _count: { _all: true },
        _sum: { pointsSpent: true },
      }),
      this.prisma.purchase.findMany({
        where: { tenantId, branchId: branch.id, ...dateWhereCreated },
        take: query.recentLimit,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          amount: true,
          currency: true,
          pointsEarned: true,
          status: true,
          createdAt: true,
          customer: { select: { id: true, fullName: true } },
          cashier: { select: { id: true, fullName: true } },
        },
      }),
      this.computeCashierActivity(tenantId, branch.id, range),
    ]);

    return {
      branch,
      range: range
        ? {
            fromDate: range.fromDate,
            toDate: range.toDate,
            timezone: range.timezone,
          }
        : null,
      statistics: {
        totalPurchases: completedAgg._count._all,
        totalRevenue: formatDecimal(completedAgg._sum.amount),
        totalPointsEarned: completedAgg._sum.pointsEarned ?? 0,
        totalRefunds: refundAgg._count._all,
        totalRefundedAmount: formatDecimal(refundAgg._sum.amount),
        confirmedVisits,
        totalRedemptions: redemptionsAgg._count._all,
        totalPointsRedeemed: redemptionsAgg._sum.pointsSpent ?? 0,
      },
      cashierPerformance,
      recentPurchases: recentPurchases.map((p) => ({
        ...p,
        amount: formatDecimal(p.amount),
      })),
    };
  }

  // ==========================================================================
  // 4. Cafe Owner Activity
  // ==========================================================================

  async getOwnerActivity(tenantId: string, query: OwnerActivityQueryDto) {
    const createdAtFilter: Prisma.DateTimeFilter = {};
    if (query.from) createdAtFilter.gte = new Date(query.from);
    if (query.to) createdAtFilter.lte = new Date(query.to);

    const where: Prisma.AuditLogWhereInput = {
      tenantId,
      ...(query.action ? { action: query.action.trim() } : {}),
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
          action: true,
          entityType: true,
          entityId: true,
          actorId: true,
          actorRole: true,
          status: true,
          metadata: true,
          createdAt: true,
          actor: { select: { id: true, fullName: true } },
        },
      }),
      this.prisma.auditLog.count({ where }),
    ]);

    return buildPaginatedResult(logs, total, query.page, query.limit);
  }

  // ==========================================================================
  // 5. Cafe Manager Dashboard, Analytics, and Activity
  // ==========================================================================

  async getManagerDashboard(
    actor: AuthenticatedUser,
    tenantId: string,
    tenantRole: TenantRole | 'SUPER_ADMIN',
    staffBranchId: string | null | undefined,
    query: ManagerDashboardQueryDto,
  ) {
    const scope = await this.authPolicy.resolveManagerScope(
      actor,
      tenantId,
      tenantRole,
      staffBranchId,
      query.branchId,
    );

    const hasDateFilter = Boolean(query.period || query.from || query.to);
    const range = hasDateFilter
      ? resolveAnalyticsDateRange({
          period: query.period,
          from: query.from,
          to: query.to,
          timezone: query.timezone,
        })
      : null;

    const branchWhere = scope.branchId ? { branchId: scope.branchId } : {};
    const cafeWhere = scope.cafeId ? { cafeId: scope.cafeId } : {};
    const dateWhereCreated = range
      ? { createdAt: { gte: range.startUtc, lt: range.endUtc } }
      : {};
    const dateWhereRedeemed = range
      ? { redeemedAt: { gte: range.startUtc, lt: range.endUtc } }
      : {};
    const dateWhereConfirmed = range
      ? { confirmedAt: { gte: range.startUtc, lt: range.endUtc } }
      : {};

    const [
      branchInfo,
      completedAgg,
      refundAgg,
      confirmedVisits,
      redemptionsAgg,
      activeCustomersCount,
      recentPurchases,
      cashierActivity,
      rewardBreakdown,
      loyaltyPrograms,
    ] = await Promise.all([
      scope.branchId
        ? this.prisma.branch.findFirst({
            where: { id: scope.branchId, tenantId, deletedAt: null },
            select: {
              id: true,
              cafeId: true,
              name: true,
              address: true,
              status: true,
              cafe: { select: { id: true, name: true, status: true } },
            },
          })
        : Promise.resolve(null),
      this.prisma.purchase.aggregate({
        where: {
          tenantId,
          status: PurchaseStatus.COMPLETED,
          ...branchWhere,
          ...dateWhereCreated,
        },
        _count: { _all: true },
        _sum: { amount: true, pointsEarned: true },
      }),
      this.prisma.purchase.aggregate({
        where: {
          tenantId,
          status: PurchaseStatus.REFUNDED,
          ...branchWhere,
          ...dateWhereCreated,
        },
        _count: { _all: true },
        _sum: { amount: true },
      }),
      this.prisma.customerVisit.count({
        where: {
          tenantId,
          status: VisitStatus.CONFIRMED,
          ...branchWhere,
          ...dateWhereConfirmed,
        },
      }),
      this.prisma.rewardRedemption.aggregate({
        where: {
          tenantId,
          status: RedemptionStatus.COMPLETED,
          ...branchWhere,
          ...dateWhereRedeemed,
        },
        _count: { _all: true },
        _sum: { pointsSpent: true },
      }),
      this.prisma.membership.count({
        where: { tenantId, ...cafeWhere, ...(scope.branchId ? { branchId: scope.branchId } : {}) },
      }),
      this.prisma.purchase.findMany({
        where: { tenantId, ...branchWhere, ...dateWhereCreated },
        take: 10,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          branchId: true,
          amount: true,
          currency: true,
          pointsEarned: true,
          status: true,
          createdAt: true,
          customer: { select: { id: true, fullName: true } },
          cashier: { select: { id: true, fullName: true } },
        },
      }),
      this.computeCashierActivity(tenantId, scope.branchId, range),
      this.computeRewardRedemptionStats(tenantId, scope.branchId, range),
      this.prisma.loyaltyProgram.findMany({
        where: { tenantId, ...cafeWhere, status: LoyaltyProgramStatus.ACTIVE },
        select: { id: true, cafeId: true, name: true, type: true, status: true },
      }),
    ]);

    return {
      scope: {
        tenantId,
        cafeId: scope.cafeId ?? null,
        branchId: scope.branchId ?? null,
        isBranchLocked: scope.isBranchLocked,
      },
      branch: branchInfo,
      statistics: {
        totalPurchases: completedAgg._count._all,
        totalRevenue: formatDecimal(completedAgg._sum.amount),
        totalPointsEarned: completedAgg._sum.pointsEarned ?? 0,
        totalRefunds: refundAgg._count._all,
        totalRefundedAmount: formatDecimal(refundAgg._sum.amount),
        confirmedVisits,
        branchJoinedCustomers: activeCustomersCount,
        totalRedemptions: redemptionsAgg._count._all,
        totalPointsRedeemed: redemptionsAgg._sum.pointsSpent ?? 0,
      },
      loyaltyPerformance: {
        activePrograms: loyaltyPrograms,
        rewardRedemptions: rewardBreakdown,
      },
      cashierActivity,
      recentPurchases: recentPurchases.map((p) => ({
        ...p,
        amount: formatDecimal(p.amount),
      })),
    };
  }

  async getManagerAnalytics(
    actor: AuthenticatedUser,
    tenantId: string,
    tenantRole: TenantRole | 'SUPER_ADMIN',
    staffBranchId: string | null | undefined,
    query: ManagerAnalyticsQueryDto,
  ) {
    const scope = await this.authPolicy.resolveManagerScope(
      actor,
      tenantId,
      tenantRole,
      staffBranchId,
      query.branchId,
    );

    const range = resolveAnalyticsDateRange({
      period: query.period,
      from: query.from,
      to: query.to,
      timezone: query.timezone,
    });

    const [core, cashierActivity, rewardRedemptionStats] = await Promise.all([
      this.computeScopedAnalytics(
        {
          tenantId: scope.tenantId,
          cafeId: scope.cafeId,
          branchId: scope.branchId,
        },
        range,
      ),
      this.computeCashierActivity(scope.tenantId, scope.branchId, range),
      this.computeRewardRedemptionStats(scope.tenantId, scope.branchId, range),
    ]);

    return {
      scope: {
        tenantId: scope.tenantId,
        cafeId: scope.cafeId ?? null,
        branchId: scope.branchId ?? null,
        isBranchLocked: scope.isBranchLocked,
      },
      range: {
        period: range.period,
        granularity: range.granularity,
        timezone: range.timezone,
        fromDate: range.fromDate,
        toDate: range.toDate,
        startUtc: range.startUtc.toISOString(),
        endUtc: range.endUtc.toISOString(),
      },
      ...core,
      cashierActivity,
      rewardRedemptionStats,
    };
  }

  async getManagerActivity(
    actor: AuthenticatedUser,
    tenantId: string,
    tenantRole: TenantRole | 'SUPER_ADMIN',
    staffBranchId: string | null | undefined,
    query: ManagerActivityQueryDto,
  ) {
    const scope = await this.authPolicy.resolveManagerScope(
      actor,
      tenantId,
      tenantRole,
      staffBranchId,
      query.branchId,
    );

    const createdAtFilter: Prisma.DateTimeFilter = {};
    if (query.from) createdAtFilter.gte = new Date(query.from);
    if (query.to) createdAtFilter.lte = new Date(query.to);

    const where: Prisma.PurchaseWhereInput = {
      tenantId,
      ...(scope.branchId ? { branchId: scope.branchId } : {}),
      ...(query.from || query.to ? { createdAt: createdAtFilter } : {}),
    };

    const [purchases, total] = await Promise.all([
      this.prisma.purchase.findMany({
        where,
        skip: query.skip,
        take: query.limit,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          branchId: true,
          cafeId: true,
          amount: true,
          currency: true,
          pointsEarned: true,
          status: true,
          createdAt: true,
          refundedAt: true,
          branch: { select: { id: true, name: true } },
          customer: { select: { id: true, fullName: true } },
          cashier: { select: { id: true, fullName: true } },
        },
      }),
      this.prisma.purchase.count({ where }),
    ]);

    const data = purchases.map((p) => ({
      id: p.id,
      type: p.status === PurchaseStatus.REFUNDED ? 'PURCHASE_REFUNDED' : 'PURCHASE_COMPLETED',
      branchId: p.branchId,
      branchName: p.branch.name,
      amount: formatDecimal(p.amount),
      currency: p.currency,
      pointsEarned: p.pointsEarned,
      status: p.status,
      customer: p.customer,
      cashier: p.cashier,
      createdAt: p.createdAt,
      refundedAt: p.refundedAt,
    }));

    return buildPaginatedResult(data, total, query.page, query.limit);
  }

  // ==========================================================================
  // Shared Database-Level Aggregation Helpers
  // ==========================================================================

  private async computeScopedAnalytics(
    scope: { tenantId: string; cafeId?: string; branchId?: string },
    range: ResolvedDateRange,
  ) {
    const cafeSql = scope.cafeId
      ? Prisma.sql`AND cafe_id = ${scope.cafeId}::uuid`
      : Prisma.empty;
    const branchSql = scope.branchId
      ? Prisma.sql`AND branch_id = ${scope.branchId}::uuid`
      : Prisma.empty;
    const branchJoinSql = scope.branchId
      ? Prisma.sql`AND p.branch_id = ${scope.branchId}::uuid`
      : Prisma.empty;

    const [purchaseRows, customerRows, pointsRows, redemptionRows] =
      await Promise.all([
        this.prisma.$queryRaw<PurchaseTrendRow[]>(Prisma.sql`
          SELECT
            to_char(date_trunc(${range.granularity}, created_at AT TIME ZONE ${range.timezone}), 'YYYY-MM-DD') AS bucket,
            COUNT(*) FILTER (WHERE status = 'COMPLETED')::bigint AS completed_count,
            COUNT(*) FILTER (WHERE status = 'REFUNDED')::bigint AS refunded_count,
            COALESCE(SUM(amount) FILTER (WHERE status = 'COMPLETED'), 0) AS revenue,
            COALESCE(SUM(amount) FILTER (WHERE status = 'REFUNDED'), 0) AS refunded_amount,
            COALESCE(SUM(points_earned) FILTER (WHERE status = 'COMPLETED'), 0)::bigint AS points_earned
          FROM purchases
          WHERE tenant_id = ${scope.tenantId}::uuid
            ${cafeSql}
            ${branchSql}
            AND created_at >= ${range.startUtc}
            AND created_at < ${range.endUtc}
          GROUP BY 1
          ORDER BY 1 ASC
        `),
        this.prisma.$queryRaw<CustomerGrowthRow[]>(Prisma.sql`
          SELECT
            to_char(date_trunc(${range.granularity}, joined_at AT TIME ZONE ${range.timezone}), 'YYYY-MM-DD') AS bucket,
            COUNT(*)::bigint AS new_customers
          FROM memberships
          WHERE tenant_id = ${scope.tenantId}::uuid
            ${cafeSql}
            ${branchSql}
            AND joined_at >= ${range.startUtc}
            AND joined_at < ${range.endUtc}
          GROUP BY 1
          ORDER BY 1 ASC
        `),
        scope.branchId
          ? this.prisma.$queryRaw<PointsTrendRow[]>(Prisma.sql`
              SELECT
                to_char(date_trunc(${range.granularity}, lt.created_at AT TIME ZONE ${range.timezone}), 'YYYY-MM-DD') AS bucket,
                COALESCE(SUM(lt.points) FILTER (WHERE lt.transaction_type = 'EARN'), 0)::bigint AS points_earned,
                COALESCE(SUM(ABS(lt.points)) FILTER (WHERE lt.transaction_type = 'REDEEM'), 0)::bigint AS points_redeemed,
                COALESCE(SUM(ABS(lt.points)) FILTER (WHERE lt.transaction_type = 'EXPIRE'), 0)::bigint AS points_expired,
                COALESCE(SUM(ABS(lt.points)) FILTER (WHERE lt.transaction_type = 'REFUND'), 0)::bigint AS points_refunded
              FROM loyalty_transactions lt
              LEFT JOIN purchases p ON p.id = lt.purchase_id
              LEFT JOIN reward_redemptions rr ON rr.id = lt.reward_redemption_id
              WHERE lt.tenant_id = ${scope.tenantId}::uuid
                ${scope.cafeId ? Prisma.sql`AND lt.cafe_id = ${scope.cafeId}::uuid` : Prisma.empty}
                AND (p.branch_id = ${scope.branchId}::uuid OR rr.branch_id = ${scope.branchId}::uuid)
                AND lt.created_at >= ${range.startUtc}
                AND lt.created_at < ${range.endUtc}
              GROUP BY 1
              ORDER BY 1 ASC
            `)
          : this.prisma.$queryRaw<PointsTrendRow[]>(Prisma.sql`
              SELECT
                to_char(date_trunc(${range.granularity}, created_at AT TIME ZONE ${range.timezone}), 'YYYY-MM-DD') AS bucket,
                COALESCE(SUM(points) FILTER (WHERE transaction_type = 'EARN'), 0)::bigint AS points_earned,
                COALESCE(SUM(ABS(points)) FILTER (WHERE transaction_type = 'REDEEM'), 0)::bigint AS points_redeemed,
                COALESCE(SUM(ABS(points)) FILTER (WHERE transaction_type = 'EXPIRE'), 0)::bigint AS points_expired,
                COALESCE(SUM(ABS(points)) FILTER (WHERE transaction_type = 'REFUND'), 0)::bigint AS points_refunded
              FROM loyalty_transactions
              WHERE tenant_id = ${scope.tenantId}::uuid
                ${cafeSql}
                AND created_at >= ${range.startUtc}
                AND created_at < ${range.endUtc}
              GROUP BY 1
              ORDER BY 1 ASC
            `),
        this.prisma.$queryRaw<RedemptionTrendRow[]>(Prisma.sql`
          SELECT
            to_char(date_trunc(${range.granularity}, redeemed_at AT TIME ZONE ${range.timezone}), 'YYYY-MM-DD') AS bucket,
            COUNT(*)::bigint AS redemptions_count,
            COALESCE(SUM(points_spent), 0)::bigint AS points_spent
          FROM reward_redemptions
          WHERE tenant_id = ${scope.tenantId}::uuid
            ${cafeSql}
            ${branchSql}
            AND status = 'COMPLETED'
            AND redeemed_at >= ${range.startUtc}
            AND redeemed_at < ${range.endUtc}
          GROUP BY 1
          ORDER BY 1 ASC
        `),
      ]);

    // Ensure unused var does not linger
    void branchJoinSql;

    let totalCompleted = 0;
    let totalRefunded = 0;
    let totalRevenueCents = 0n;
    let totalRefundedCents = 0n;
    const purchaseTrends = purchaseRows.map((r) => {
      const completed = Number(r.completed_count);
      const refunded = Number(r.refunded_count);
      const revStr = formatDecimal(r.revenue);
      const refStr = formatDecimal(r.refunded_amount);
      totalCompleted += completed;
      totalRefunded += refunded;
      totalRevenueCents += BigInt(Math.round(Number(revStr) * 100));
      totalRefundedCents += BigInt(Math.round(Number(refStr) * 100));
      return {
        bucket: r.bucket,
        completedPurchases: completed,
        refundedPurchases: refunded,
        revenue: revStr,
        refundedAmount: refStr,
        pointsEarned: Number(r.points_earned ?? 0n),
      };
    });

    let totalNewCustomers = 0;
    const customerGrowth = customerRows.map((r) => {
      const count = Number(r.new_customers);
      totalNewCustomers += count;
      return { bucket: r.bucket, newCustomers: count };
    });

    let totalPointsEarned = 0;
    let totalPointsRedeemed = 0;
    const pointsTrends = pointsRows.map((r) => {
      const earned = Number(r.points_earned);
      const redeemed = Number(r.points_redeemed);
      totalPointsEarned += earned;
      totalPointsRedeemed += redeemed;
      return {
        bucket: r.bucket,
        pointsEarned: earned,
        pointsRedeemed: redeemed,
        pointsExpired: Number(r.points_expired),
        pointsRefunded: Number(r.points_refunded),
      };
    });

    let totalRedemptions = 0;
    const rewardRedemptionTrends = redemptionRows.map((r) => {
      const count = Number(r.redemptions_count);
      totalRedemptions += count;
      return {
        bucket: r.bucket,
        redemptionsCount: count,
        pointsSpent: Number(r.points_spent),
      };
    });

    const formatCents = (cents: bigint) => {
      const neg = cents < 0n;
      const abs = neg ? -cents : cents;
      return `${neg ? '-' : ''}${abs / 100n}.${(abs % 100n).toString().padStart(2, '0')}`;
    };

    return {
      summary: {
        completedPurchases: totalCompleted,
        refundedPurchases: totalRefunded,
        totalRevenue: formatCents(totalRevenueCents),
        totalRefundedAmount: formatCents(totalRefundedCents),
        newCustomers: totalNewCustomers,
        pointsEarned: totalPointsEarned,
        pointsRedeemed: totalPointsRedeemed,
        rewardRedemptions: totalRedemptions,
      },
      purchaseTrends,
      customerGrowth,
      pointsTrends,
      rewardRedemptionTrends,
    };
  }

  private async computeBranchPerformance(
    tenantId: string,
    range: ResolvedDateRange,
    cafeId?: string,
    branchId?: string,
  ) {
    const branches = await this.prisma.branch.findMany({
      where: {
        tenantId,
        deletedAt: null,
        ...(cafeId ? { cafeId } : {}),
        ...(branchId ? { id: branchId } : {}),
      },
      select: {
        id: true,
        cafeId: true,
        name: true,
        status: true,
        cafe: { select: { name: true } },
      },
      orderBy: { name: 'asc' },
    });

    if (branches.length === 0) return [];
    const branchIds = branches.map((b) => b.id);

    const [purchases, refunds, redemptions, visits] = await Promise.all([
      this.prisma.purchase.groupBy({
        by: ['branchId'],
        where: {
          tenantId,
          branchId: { in: branchIds },
          status: PurchaseStatus.COMPLETED,
          createdAt: { gte: range.startUtc, lt: range.endUtc },
        },
        _count: { _all: true },
        _sum: { amount: true, pointsEarned: true },
      }),
      this.prisma.purchase.groupBy({
        by: ['branchId'],
        where: {
          tenantId,
          branchId: { in: branchIds },
          status: PurchaseStatus.REFUNDED,
          createdAt: { gte: range.startUtc, lt: range.endUtc },
        },
        _count: { _all: true },
      }),
      this.prisma.rewardRedemption.groupBy({
        by: ['branchId'],
        where: {
          tenantId,
          branchId: { in: branchIds },
          status: RedemptionStatus.COMPLETED,
          redeemedAt: { gte: range.startUtc, lt: range.endUtc },
        },
        _count: { _all: true },
        _sum: { pointsSpent: true },
      }),
      this.prisma.customerVisit.groupBy({
        by: ['branchId'],
        where: {
          tenantId,
          branchId: { in: branchIds },
          status: VisitStatus.CONFIRMED,
          confirmedAt: { gte: range.startUtc, lt: range.endUtc },
        },
        _count: { _all: true },
      }),
    ]);

    const pMap = new Map(purchases.map((r) => [r.branchId, r]));
    const rMap = new Map(refunds.map((r) => [r.branchId, r._count._all]));
    const redMap = new Map(
      redemptions
        .filter((r): r is typeof r & { branchId: string } => Boolean(r.branchId))
        .map((r) => [r.branchId, r]),
    );
    const vMap = new Map(visits.map((r) => [r.branchId, r._count._all]));

    return branches.map((b) => ({
      branchId: b.id,
      branchName: b.name,
      cafeId: b.cafeId,
      cafeName: b.cafe.name,
      status: b.status,
      completedPurchases: pMap.get(b.id)?._count._all ?? 0,
      revenue: formatDecimal(pMap.get(b.id)?._sum.amount),
      pointsEarned: pMap.get(b.id)?._sum.pointsEarned ?? 0,
      refunds: rMap.get(b.id) ?? 0,
      rewardRedemptions: redMap.get(b.id)?._count._all ?? 0,
      pointsRedeemed: redMap.get(b.id)?._sum.pointsSpent ?? 0,
      confirmedVisits: vMap.get(b.id) ?? 0,
    }));
  }

  private async computeLoyaltyProgramPerformance(
    tenantId: string,
    range: ResolvedDateRange,
    cafeId?: string,
    branchId?: string,
  ) {
    const programs = await this.prisma.loyaltyProgram.findMany({
      where: {
        tenantId,
        ...(cafeId ? { cafeId } : {}),
      },
      select: {
        id: true,
        cafeId: true,
        name: true,
        type: true,
        status: true,
        cafe: { select: { name: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (programs.length === 0) return [];
    const programIds = programs.map((p) => p.id);

    const purchaseByProgram = await this.prisma.purchase.groupBy({
      by: ['loyaltyProgramId'],
      where: {
        tenantId,
        loyaltyProgramId: { in: programIds },
        status: PurchaseStatus.COMPLETED,
        ...(branchId ? { branchId } : {}),
        createdAt: { gte: range.startUtc, lt: range.endUtc },
      },
      _count: { _all: true },
      _sum: { amount: true, pointsEarned: true },
    });

    const pMap = new Map(
      purchaseByProgram
        .filter((r): r is typeof r & { loyaltyProgramId: string } =>
          Boolean(r.loyaltyProgramId),
        )
        .map((r) => [r.loyaltyProgramId, r]),
    );

    return programs.map((p) => ({
      programId: p.id,
      name: p.name,
      type: p.type,
      status: p.status,
      cafeId: p.cafeId,
      cafeName: p.cafe.name,
      qualifyingPurchases: pMap.get(p.id)?._count._all ?? 0,
      revenue: formatDecimal(pMap.get(p.id)?._sum.amount),
      pointsEarned: pMap.get(p.id)?._sum.pointsEarned ?? 0,
    }));
  }

  private async computeCashierActivity(
    tenantId: string,
    branchId: string | undefined,
    range: ResolvedDateRange | null,
  ) {
    const dateCreated = range
      ? { createdAt: { gte: range.startUtc, lt: range.endUtc } }
      : {};
    const dateRedeemed = range
      ? { redeemedAt: { gte: range.startUtc, lt: range.endUtc } }
      : {};
    const dateConfirmed = range
      ? { confirmedAt: { gte: range.startUtc, lt: range.endUtc } }
      : {};

    const [purchaseGroups, redemptionGroups, visitGroups] = await Promise.all([
      this.prisma.purchase.groupBy({
        by: ['cashierId'],
        where: {
          tenantId,
          ...(branchId ? { branchId } : {}),
          status: PurchaseStatus.COMPLETED,
          ...dateCreated,
        },
        _count: { _all: true },
        _sum: { amount: true },
      }),
      this.prisma.rewardRedemption.groupBy({
        by: ['cashierId'],
        where: {
          tenantId,
          ...(branchId ? { branchId } : {}),
          cashierId: { not: null },
          status: RedemptionStatus.COMPLETED,
          ...dateRedeemed,
        },
        _count: { _all: true },
      }),
      this.prisma.customerVisit.groupBy({
        by: ['confirmedByCashierId'],
        where: {
          tenantId,
          ...(branchId ? { branchId } : {}),
          confirmedByCashierId: { not: null },
          status: VisitStatus.CONFIRMED,
          ...dateConfirmed,
        },
        _count: { _all: true },
      }),
    ]);

    const cashierIds = Array.from(
      new Set<string>([
        ...purchaseGroups.map((r) => r.cashierId),
        ...redemptionGroups
          .map((r) => r.cashierId)
          .filter((id): id is string => Boolean(id)),
        ...visitGroups
          .map((r) => r.confirmedByCashierId)
          .filter((id): id is string => Boolean(id)),
      ]),
    );

    if (cashierIds.length === 0) return [];

    const users = await this.prisma.user.findMany({
      where: { id: { in: cashierIds } },
      select: { id: true, fullName: true },
    });
    const userMap = new Map(users.map((u) => [u.id, u.fullName]));
    const pMap = new Map(purchaseGroups.map((r) => [r.cashierId, r]));
    const rMap = new Map(
      redemptionGroups
        .filter((r): r is typeof r & { cashierId: string } => Boolean(r.cashierId))
        .map((r) => [r.cashierId, r._count._all]),
    );
    const vMap = new Map(
      visitGroups
        .filter((r): r is typeof r & { confirmedByCashierId: string } =>
          Boolean(r.confirmedByCashierId),
        )
        .map((r) => [r.confirmedByCashierId, r._count._all]),
    );

    return cashierIds.map((cashierId) => ({
      cashierId,
      fullName: userMap.get(cashierId) ?? 'Unknown Staff',
      purchasesProcessed: pMap.get(cashierId)?._count._all ?? 0,
      revenueProcessed: formatDecimal(pMap.get(cashierId)?._sum.amount),
      redemptionsProcessed: rMap.get(cashierId) ?? 0,
      visitsConfirmed: vMap.get(cashierId) ?? 0,
    }));
  }

  private async computeRewardRedemptionStats(
    tenantId: string,
    branchId: string | undefined,
    range: ResolvedDateRange | null,
  ) {
    const groups = await this.prisma.rewardRedemption.groupBy({
      by: ['rewardId'],
      where: {
        tenantId,
        ...(branchId ? { branchId } : {}),
        status: RedemptionStatus.COMPLETED,
        ...(range
          ? { redeemedAt: { gte: range.startUtc, lt: range.endUtc } }
          : {}),
      },
      _count: { _all: true },
      _sum: { pointsSpent: true },
    });

    if (groups.length === 0) return [];

    const rewards = await this.prisma.reward.findMany({
      where: { id: { in: groups.map((g) => g.rewardId) }, tenantId },
      select: { id: true, name: true, rewardType: true, status: true },
    });
    const rewardMap = new Map(rewards.map((r) => [r.id, r]));

    return groups
      .map((g) => ({
        rewardId: g.rewardId,
        rewardName: rewardMap.get(g.rewardId)?.name ?? 'Unknown Reward',
        rewardType: rewardMap.get(g.rewardId)?.rewardType ?? null,
        redemptionsCount: g._count._all,
        pointsSpent: g._sum.pointsSpent ?? 0,
      }))
      .sort((a, b) => b.redemptionsCount - a.redemptionsCount);
  }
}
