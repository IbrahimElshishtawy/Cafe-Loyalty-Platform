import { assertValidUuid, buildQueryString } from '@/lib/query-params';
import { apiRequest, type ApiRequestOptions } from '@/services/api';
import type { BranchItem, CafeItem, PaginatedResponse } from '@/types/api';
import type {
  CafeRedemptionsQuery,
  CafeRedemptionsResponse,
  CreateBranchPayload,
  CreateCafePayload,
  OwnerActivityQuery,
  OwnerActivityResponse,
  OwnerAnalyticsQuery,
  OwnerAnalyticsResponse,
  OwnerBranchDetailQuery,
  OwnerBranchDetailResponse,
  OwnerBranchesQuery,
  OwnerBranchesResponse,
  OwnerOverviewQuery,
  OwnerOverviewResponse,
  PaginationQuery,
  UpdateBranchPayload,
  UpdateCafePayload,
} from '@/types/dashboard';

export type DashboardRequestOptions = Pick<
  ApiRequestOptions,
  'signal' | 'tenantId'
>;

// ============================================================================
// Query Path Builders (safe for both imperative calls and `useApiQuery`)
// ============================================================================

export function buildOwnerOverviewPath(query?: OwnerOverviewQuery): string {
  return `/dashboard/overview${buildQueryString(query)}`;
}

export function buildOwnerAnalyticsPath(query?: OwnerAnalyticsQuery): string {
  return `/dashboard/analytics${buildQueryString(query)}`;
}

export function buildOwnerBranchesPath(query?: OwnerBranchesQuery): string {
  return `/dashboard/branches${buildQueryString(query)}`;
}

export function buildOwnerBranchDetailPath(
  branchId: string,
  query?: OwnerBranchDetailQuery,
): string {
  const safeBranchId = assertValidUuid(branchId, 'branchId');
  return `/dashboard/branches/${safeBranchId}${buildQueryString(query)}`;
}

export function buildOwnerActivityPath(query?: OwnerActivityQuery): string {
  return `/dashboard/activity${buildQueryString(query)}`;
}

export function buildCafesListPath(query?: PaginationQuery): string {
  return `/cafes${buildQueryString(query)}`;
}

export function buildCafeBranchesListPath(
  cafeId: string,
  query?: PaginationQuery,
): string {
  const safeCafeId = assertValidUuid(cafeId, 'cafeId');
  return `/cafes/${safeCafeId}/branches${buildQueryString(query)}`;
}

export function buildCafeRedemptionsPath(
  cafeId: string,
  query?: CafeRedemptionsQuery,
): string {
  const safeCafeId = assertValidUuid(cafeId, 'cafeId');
  return `/rewards/redemptions/cafe/${safeCafeId}${buildQueryString(query)}`;
}

// ============================================================================
// Owner Dashboard Endpoints (OWNER / SUPER_ADMIN only — enforced by backend)
// ============================================================================

export function getOwnerOverview(
  query?: OwnerOverviewQuery,
  options?: DashboardRequestOptions,
): Promise<OwnerOverviewResponse> {
  return apiRequest<OwnerOverviewResponse>(
    buildOwnerOverviewPath(query),
    options,
  );
}

export function getOwnerAnalytics(
  query?: OwnerAnalyticsQuery,
  options?: DashboardRequestOptions,
): Promise<OwnerAnalyticsResponse> {
  return apiRequest<OwnerAnalyticsResponse>(
    buildOwnerAnalyticsPath(query),
    options,
  );
}

export function getOwnerBranches(
  query?: OwnerBranchesQuery,
  options?: DashboardRequestOptions,
): Promise<OwnerBranchesResponse> {
  return apiRequest<OwnerBranchesResponse>(
    buildOwnerBranchesPath(query),
    options,
  );
}

export function getOwnerBranchDetail(
  branchId: string,
  query?: OwnerBranchDetailQuery,
  options?: DashboardRequestOptions,
): Promise<OwnerBranchDetailResponse> {
  return apiRequest<OwnerBranchDetailResponse>(
    buildOwnerBranchDetailPath(branchId, query),
    options,
  );
}

export function getOwnerActivity(
  query?: OwnerActivityQuery,
  options?: DashboardRequestOptions,
): Promise<OwnerActivityResponse> {
  return apiRequest<OwnerActivityResponse>(
    buildOwnerActivityPath(query),
    options,
  );
}

// ============================================================================
// Operational Cafe Management Endpoints (/cafes)
// ============================================================================

export function listCafes(
  query?: PaginationQuery,
  options?: DashboardRequestOptions,
): Promise<PaginatedResponse<CafeItem>> {
  return apiRequest<PaginatedResponse<CafeItem>>(
    buildCafesListPath(query),
    options,
  );
}

export function getCafe(
  cafeId: string,
  options?: DashboardRequestOptions,
): Promise<CafeItem> {
  const safeCafeId = assertValidUuid(cafeId, 'cafeId');
  return apiRequest<CafeItem>(`/cafes/${safeCafeId}`, options);
}

export function createCafe(
  payload: CreateCafePayload,
  options?: DashboardRequestOptions,
): Promise<CafeItem> {
  return apiRequest<CafeItem>('/cafes', {
    ...options,
    method: 'POST',
    body: payload,
  });
}

export function updateCafe(
  cafeId: string,
  payload: UpdateCafePayload,
  options?: DashboardRequestOptions,
): Promise<CafeItem> {
  const safeCafeId = assertValidUuid(cafeId, 'cafeId');
  return apiRequest<CafeItem>(`/cafes/${safeCafeId}`, {
    ...options,
    method: 'PATCH',
    body: payload,
  });
}

// ============================================================================
// Operational Branch Management Endpoints (/cafes/:cafeId/branches, /branches/:id)
// ============================================================================

export function listCafeBranches(
  cafeId: string,
  query?: PaginationQuery,
  options?: DashboardRequestOptions,
): Promise<PaginatedResponse<BranchItem>> {
  return apiRequest<PaginatedResponse<BranchItem>>(
    buildCafeBranchesListPath(cafeId, query),
    options,
  );
}

export function createBranch(
  cafeId: string,
  payload: CreateBranchPayload,
  options?: DashboardRequestOptions,
): Promise<BranchItem> {
  const safeCafeId = assertValidUuid(cafeId, 'cafeId');
  return apiRequest<BranchItem>(`/cafes/${safeCafeId}/branches`, {
    ...options,
    method: 'POST',
    body: payload,
  });
}

export function updateBranch(
  branchId: string,
  payload: UpdateBranchPayload,
  options?: DashboardRequestOptions,
): Promise<BranchItem> {
  const safeBranchId = assertValidUuid(branchId, 'branchId');
  return apiRequest<BranchItem>(`/branches/${safeBranchId}`, {
    ...options,
    method: 'PATCH',
    body: payload,
  });
}

// ============================================================================
// Loyalty Redemption History Endpoint (/rewards/redemptions/cafe/:cafeId)
// ============================================================================

export function listCafeRedemptions(
  cafeId: string,
  query?: CafeRedemptionsQuery,
  options?: DashboardRequestOptions,
): Promise<CafeRedemptionsResponse> {
  return apiRequest<CafeRedemptionsResponse>(
    buildCafeRedemptionsPath(cafeId, query),
    options,
  );
}
