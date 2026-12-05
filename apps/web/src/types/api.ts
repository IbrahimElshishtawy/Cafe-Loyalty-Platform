export type PlatformRole = 'USER' | 'SUPER_ADMIN';
export type TenantRole = 'OWNER' | 'MANAGER' | 'CASHIER';
export type LoyaltyProgramType = 'POINTS_BASED' | 'VISITS_BASED' | 'SPENDING_BASED';
export type LoyaltyProgramStatus = 'ACTIVE' | 'INACTIVE' | 'ARCHIVED';
export type MembershipStatus = 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED' | 'REVOKED';
export type PurchaseStatus = 'COMPLETED' | 'REFUNDED' | 'CANCELLED';
export type RewardStatus = 'ACTIVE' | 'INACTIVE' | 'ARCHIVED';
export type RewardType = 'FREE_ITEM' | 'FIXED_DISCOUNT' | 'PERCENTAGE_DISCOUNT' | 'VOUCHER';

export interface PaginatedResponse<T> {
  data: T[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

export interface TenantMembershipSummary {
  tenantId: string;
  role: TenantRole;
  status: string;
  branchId: string | null;
  tenant: {
    id: string;
    name: string;
    slug: string;
    status: string;
  };
}

export interface UserProfile {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  platformRole: PlatformRole;
  status: string;
  createdAt?: string;
  tenantMemberships?: TenantMembershipSummary[];
}

export interface AuthResponse {
  user: UserProfile;
  accessToken: string;
  refreshToken: string;
  tokenType: string;
}

export interface BranchItem {
  id: string;
  tenantId: string;
  cafeId: string;
  publicCode?: string | null;
  name: string;
  address: string | null;
  latitude: string | null;
  longitude: string | null;
  geofenceRadius: number;
  checkinRadiusMeters?: number;
  checkinMaxAccuracyMeters?: number;
  checkinMaxLocationAgeSeconds?: number;
  checkinChallengeTtlSeconds?: number;
  status: 'ACTIVE' | 'INACTIVE';
  createdAt: string;
}

export interface CafeLoyaltyRuleSummary {
  id: string;
  tenantId?: string;
  cafeId?: string;
  amountPerPoint: string | number;
  minRedeemPoints: number;
  currency: string;
}

export interface CafeItem {
  id: string;
  tenantId: string;
  publicCode?: string | null;
  name: string;
  description: string | null;
  logoUrl: string | null;
  status: 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';
  createdAt: string;
  updatedAt?: string;
  loyaltyRule?: CafeLoyaltyRuleSummary | null;
  branches?: BranchItem[];
  _count?: {
    branches: number;
    memberships: number;
  };
}

export interface MembershipItem {
  id: string;
  tenantId: string;
  cafeId: string;
  branchId: string | null;
  customerId: string;
  membershipNumber: string;
  status: MembershipStatus;
  joinedAt: string;
  customer: {
    id: string;
    fullName: string;
    email: string | null;
    phone: string | null;
  };
  branch?: { id: string; name: string } | null;
}

export interface PurchaseItem {
  id: string;
  tenantId: string;
  cafeId: string;
  branchId: string;
  customerId: string;
  grossAmount: string;
  discountAmount: string;
  netEligibleAmount: string;
  currency: string;
  pointsEarned: number;
  loyaltyProgramType: LoyaltyProgramType | null;
  loyaltyProgramVersion: number | null;
  status: PurchaseStatus;
  idempotencyKey: string;
  createdAt: string;
  refundedAt?: string | null;
  refundReason?: string | null;
  customer?: { id: string; fullName: string };
  branch?: { id: string; name: string };
  cashier?: { id: string; fullName: string };
}

export interface LoyaltyProgramItem {
  id: string;
  tenantId: string;
  cafeId: string;
  name: string;
  type: LoyaltyProgramType;
  status: LoyaltyProgramStatus;
  version: number;
  configuration: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  versions?: Array<{
    id: string;
    version: number;
    type: LoyaltyProgramType;
    configuration: Record<string, unknown>;
    createdAt: string;
  }>;
}

export interface RewardItem {
  id: string;
  tenantId: string;
  cafeId: string;
  loyaltyProgramId: string | null;
  name: string;
  description: string | null;
  rewardType: RewardType;
  pointsRequired: number;
  requiredVisits: number | null;
  requiredSpending: string | null;
  maxRedemptionsPerCustomer: number | null;
  status: RewardStatus;
  validFrom: string | null;
  validUntil: string | null;
  createdAt: string;
}

export interface CafeVisitStats {
  cafeId: string;
  cafeName: string;
  totalInitiatedVisits: number;
  totalConfirmedVisits: number;
  uniqueCustomers: number;
  visitsByBranch: Array<{
    branchId: string;
    branchName: string;
    initiatedVisits: number;
    confirmedVisits: number;
  }>;
  activityByPeriod: {
    day: number;
    week: number;
    month: number;
  };
  inactiveCustomers: {
    inactiveDays: number;
    count: number;
  };
}

export interface BranchQrResponse {
  id: string;
  branchId: string;
  cafeId: string;
  cafePublicCode?: string | null;
  branchPublicCode?: string | null;
  publicCheckinPath?: string | null;
  tokenType: string;
  qrCode: string;
  createdAt: string;
}

export interface PublicQrLandingResponse {
  cafe: {
    publicCode: string;
    name: string;
    description: string | null;
    logoUrl: string | null;
  };
  branch: {
    publicCode: string;
    name: string;
    address: string | null;
    gpsConfigured: boolean;
  };
  loyaltyProgram: {
    active: boolean;
    name: string | null;
    type: LoyaltyProgramType | null;
    version: number | null;
    pointsPerVisit: number;
  };
  checkinConfig: {
    allowedRadiusMeters: number;
    maxAccuracyMeters: number;
    maxLocationAgeSeconds: number;
    challengeTtlSeconds: number;
  };
}

export interface CustomerSessionState {
  authenticated: boolean;
  isPreSession: boolean;
  customer: {
    displayName: string;
    isAnonymous: boolean;
    createdAt: string | null;
  } | null;
  expiresAt: string | null;
}

export interface VisitChallengeResponse {
  challengeId: string;
  expiresAt: string;
  ttlSeconds: number;
  cafeName: string;
  branchName: string;
  checkinConfig: {
    allowedRadiusMeters: number;
    maxAccuracyMeters: number;
    maxLocationAgeSeconds: number;
  };
}

export interface CheckinSuccessResponse {
  visit: {
    id: string;
    status: string;
    verificationMethod: string;
    confirmedAt: string;
    cafe: { id: string; name: string; publicCode: string | null };
    branch: { id: string; name: string; publicCode: string | null };
    pointsAwarded: number;
    visitsAwarded: number;
  };
  customer: {
    displayName: string;
  };
  newPointsBalance: number | null;
  idempotentReplay: boolean;
}

export interface FallbackQrResponse {
  challengeId: string;
  fallbackCode: string;
  expiresAt: string;
}

export interface IssuedVisitPassResponse {
  passId: string;
  passToken: string;
  expiresAt: string;
  ttlSeconds: number;
  branchId: string;
  cafeId: string;
  customerDisplayName: string;
}

export interface TenantMemberItem {
  id: string;
  tenantId: string;
  userId: string;
  branchId: string | null;
  role: TenantRole;
  status: string;
  createdAt: string;
  user: {
    id: string;
    fullName: string;
    email: string | null;
    phone: string | null;
    status: string;
  };
  branch?: { id: string; name: string } | null;
}

export interface CustomerLoyaltyStatus {
  cafe: { id: string; name: string; status: string };
  membership: { id: string; membershipNumber: string; status: MembershipStatus };
  activeProgram: {
    id: string;
    name: string;
    type: LoyaltyProgramType;
    version: number;
    configuration: Record<string, unknown>;
  } | null;
  pointsWallet: {
    currentBalance: number;
    lifetimeEarned: number;
    lifetimeRedeemed: number;
  };
  progress: {
    qualifyingVisitsCount: number;
    lifetimeQualifyingVisits: number;
    qualifyingSpendingAmount: string;
    lifetimeQualifyingSpending: string;
  };
}
