import type {
  LoyaltyProgramStatus,
  LoyaltyProgramType,
  PaginatedResponse,
  PurchaseStatus,
  RewardType,
  TenantRole,
} from './api';

export type AnalyticsPeriod = 'daily' | 'weekly' | 'monthly' | 'custom';
export type AnalyticsGranularity = 'day' | 'week' | 'month';
export type CafeStatus = 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';
export type BranchStatus = 'ACTIVE' | 'INACTIVE';

export interface PaginationQuery {
  page?: number;
  limit?: number;
}

export interface DateRangeQuery {
  period?: AnalyticsPeriod;
  from?: string;
  to?: string;
  timezone?: string;
}

// ============================================================================
// 1. Owner Overview — GET /dashboard/overview
// ============================================================================

export interface OwnerOverviewQuery {
  /**
   * Optional cafe UUID within the authorized tenant.
   * Omitted (undefined / null) means "All Cafes" across the active tenant.
   */
  cafeId?: string | null;
}

export interface OwnerOverviewScope {
  tenantId: string;
  cafeId: string | null;
}

export interface OwnerOverviewMetrics {
  totalCafes: number;
  totalBranches: number;
  totalCustomers: number;
  activeLoyaltyPrograms: number;
  totalPointsIssued: number;
  totalPointsRedeemed: number;
  totalActiveRewards: number;
  totalPurchases: number;
  totalRevenue: string;
  totalRefunds: number;
  totalRefundedAmount: string;
}

export interface OwnerOverviewRecentActivityItem {
  id: string;
  action: string;
  entityType: string | null;
  entityId: string | null;
  actorRole: string | null;
  status: string;
  createdAt: string;
  actor: {
    id: string;
    fullName: string;
  } | null;
}

export interface OwnerOverviewRecentPurchaseItem {
  id: string;
  cafeId: string;
  branchId: string;
  amount: string;
  currency: string;
  pointsEarned: number;
  status: PurchaseStatus;
  createdAt: string;
  branch: {
    id: string;
    name: string;
  };
  customer: {
    id: string;
    fullName: string;
  };
}

export interface OwnerOverviewResponse {
  scope: OwnerOverviewScope;
  metrics: OwnerOverviewMetrics;
  recentActivity: OwnerOverviewRecentActivityItem[];
  recentPurchases: OwnerOverviewRecentPurchaseItem[];
}

// ============================================================================
// 2. Owner Analytics — GET /dashboard/analytics
// ============================================================================

export interface OwnerAnalyticsQuery extends DateRangeQuery {
  cafeId?: string | null;
  branchId?: string | null;
}

export interface OwnerAnalyticsScope {
  tenantId: string;
  cafeId: string | null;
  branchId: string | null;
}

export interface ResolvedAnalyticsRangeDto {
  period: AnalyticsPeriod;
  granularity: AnalyticsGranularity;
  timezone: string;
  fromDate: string;
  toDate: string;
  startUtc: string;
  endUtc: string;
}

export interface AnalyticsSummaryDto {
  completedPurchases: number;
  refundedPurchases: number;
  totalRevenue: string;
  totalRefundedAmount: string;
  newCustomers: number;
  pointsEarned: number;
  pointsRedeemed: number;
  rewardRedemptions: number;
}

export interface PurchaseTrendPoint {
  bucket: string;
  completedPurchases: number;
  refundedPurchases: number;
  revenue: string;
  refundedAmount: string;
  pointsEarned: number;
}

export interface CustomerGrowthPoint {
  bucket: string;
  newCustomers: number;
}

export interface PointsTrendPoint {
  bucket: string;
  pointsEarned: number;
  pointsRedeemed: number;
  pointsExpired: number;
  pointsRefunded: number;
}

export interface RewardRedemptionTrendPoint {
  bucket: string;
  redemptionsCount: number;
  pointsSpent: number;
}

export interface BranchPerformanceItem {
  branchId: string;
  branchName: string;
  cafeId: string;
  cafeName: string;
  status: BranchStatus;
  completedPurchases: number;
  revenue: string;
  pointsEarned: number;
  refunds: number;
  rewardRedemptions: number;
  pointsRedeemed: number;
  confirmedVisits: number;
}

export interface LoyaltyProgramPerformanceItem {
  programId: string;
  name: string;
  type: LoyaltyProgramType;
  status: LoyaltyProgramStatus;
  cafeId: string;
  cafeName: string;
  qualifyingPurchases: number;
  revenue: string;
  pointsEarned: number;
}

export interface OwnerAnalyticsResponse {
  scope: OwnerAnalyticsScope;
  range: ResolvedAnalyticsRangeDto;
  summary: AnalyticsSummaryDto;
  purchaseTrends: PurchaseTrendPoint[];
  customerGrowth: CustomerGrowthPoint[];
  pointsTrends: PointsTrendPoint[];
  rewardRedemptionTrends: RewardRedemptionTrendPoint[];
  branchPerformance: BranchPerformanceItem[];
  loyaltyProgramPerformance: LoyaltyProgramPerformanceItem[];
}

// ============================================================================
// 3. Owner Branch Comparison — GET /dashboard/branches
// ============================================================================

export interface OwnerBranchesQuery extends PaginationQuery, DateRangeQuery {
  cafeId?: string | null;
}

export interface OwnerBranchStatistics {
  totalPurchases: number;
  totalRevenue: string;
  totalPointsEarned: number;
  totalRefunds: number;
  totalRefundedAmount: string;
  confirmedVisits: number;
  totalRedemptions: number;
  totalPointsRedeemedAtBranch: number;
}

export interface OwnerBranchStaffPerformance {
  memberId: string;
  userId: string;
  fullName: string;
  role: TenantRole;
  status: string;
  purchasesProcessed: number;
  revenueProcessed: string;
}

export interface OwnerBranchComparisonItem {
  id: string;
  cafeId: string;
  cafe: {
    id: string;
    name: string;
    status: CafeStatus;
  };
  name: string;
  address: string | null;
  status: BranchStatus;
  createdAt: string;
  statistics: OwnerBranchStatistics;
  staffPerformance: OwnerBranchStaffPerformance[];
}

export type OwnerBranchesResponse = PaginatedResponse<OwnerBranchComparisonItem>;

// ============================================================================
// 4. Owner Branch Detail — GET /dashboard/branches/:branchId
// ============================================================================

export interface OwnerBranchDetailQuery extends DateRangeQuery {
  recentLimit?: number;
}

export interface CashierPerformanceItem {
  cashierId: string;
  fullName: string;
  purchasesProcessed: number;
  revenueProcessed: string;
  redemptionsProcessed: number;
  visitsConfirmed: number;
}

export interface OwnerBranchDetailRecentPurchase {
  id: string;
  amount: string;
  currency: string;
  pointsEarned: number;
  status: PurchaseStatus;
  createdAt: string;
  customer: {
    id: string;
    fullName: string;
  };
  cashier: {
    id: string;
    fullName: string;
  };
}

export interface OwnerBranchDetailResponse {
  branch: {
    id: string;
    cafeId: string;
    name: string;
    address: string | null;
    status: BranchStatus;
    createdAt: string;
    cafe: {
      id: string;
      name: string;
      status: CafeStatus;
    };
  };
  range: {
    fromDate: string;
    toDate: string;
    timezone: string;
  } | null;
  statistics: {
    totalPurchases: number;
    totalRevenue: string;
    totalPointsEarned: number;
    totalRefunds: number;
    totalRefundedAmount: string;
    confirmedVisits: number;
    totalRedemptions: number;
    totalPointsRedeemed: number;
  };
  cashierPerformance: CashierPerformanceItem[];
  recentPurchases: OwnerBranchDetailRecentPurchase[];
}

// ============================================================================
// 5. Owner Activity Log — GET /dashboard/activity
// ============================================================================

export interface OwnerActivityQuery extends PaginationQuery {
  action?: string;
  from?: string;
  to?: string;
  timezone?: string;
}

export interface OwnerActivityItem {
  id: string;
  action: string;
  entityType: string | null;
  entityId: string | null;
  actorId: string | null;
  actorRole: string | null;
  status: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  actor: {
    id: string;
    fullName: string;
  } | null;
}

export type OwnerActivityResponse = PaginatedResponse<OwnerActivityItem>;

// ============================================================================
// 6. Cafe Management Payloads — POST /cafes, PATCH /cafes/:cafeId
// ============================================================================

export interface CreateCafePayload {
  name: string;
  description?: string;
  logoUrl?: string;
  amountPerPoint?: number;
  minRedeemPoints?: number;
  currency?: string;
}

export interface UpdateCafePayload {
  name?: string;
  description?: string;
  logoUrl?: string;
  status?: CafeStatus;
}

// ============================================================================
// 7. Branch Management Payloads — POST /cafes/:cafeId/branches, PATCH /branches/:branchId
// ============================================================================

export interface CreateBranchPayload {
  name: string;
  address?: string;
  latitude?: number;
  longitude?: number;
  geofenceRadius?: number;
  checkinRadiusMeters?: number;
  checkinMaxAccuracyMeters?: number;
  checkinMaxLocationAgeSeconds?: number;
  checkinChallengeTtlSeconds?: number;
}

export interface UpdateBranchPayload {
  name?: string;
  address?: string;
  latitude?: number;
  longitude?: number;
  geofenceRadius?: number;
  checkinRadiusMeters?: number;
  checkinMaxAccuracyMeters?: number;
  checkinMaxLocationAgeSeconds?: number;
  checkinChallengeTtlSeconds?: number;
  status?: BranchStatus;
}

// ============================================================================
// 8. Loyalty Redemption History — GET /rewards/redemptions/cafe/:cafeId
// ============================================================================

export type CafeRedemptionsQuery = PaginationQuery;

export interface CafeRedemptionItem {
  id: string;
  tenantId: string;
  cafeId: string;
  branchId: string | null;
  customerId: string;
  rewardId: string;
  cashierId: string | null;
  pointsSpent: number;
  status: string;
  redeemedAt: string;
  customer: {
    id: string;
    fullName: string;
  };
  branch: {
    id: string;
    name: string;
  } | null;
  reward: {
    id: string;
    name: string;
    rewardType: RewardType;
  };
}

export type CafeRedemptionsResponse = PaginatedResponse<CafeRedemptionItem>;
