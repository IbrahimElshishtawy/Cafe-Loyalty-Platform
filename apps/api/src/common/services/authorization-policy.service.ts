import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PlatformRole, TenantRole } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import {
  Permission,
  resolveRolePermissions,
} from '../authorization/permissions';
import { AuthenticatedUser } from '../decorators/current-user.decorator';

export interface ResolvedOwnerScope {
  tenantId: string;
  cafeId?: string;
  branchId?: string;
}

export interface ResolvedManagerScope {
  tenantId: string;
  branchId?: string;
  cafeId?: string;
  isBranchLocked: boolean;
}

@Injectable()
export class AuthorizationPolicyService {
  constructor(private readonly prisma: PrismaService) {}

  hasPermission(
    actor: AuthenticatedUser,
    tenantRole: TenantRole | 'SUPER_ADMIN' | undefined,
    permission: Permission,
  ): boolean {
    return resolveRolePermissions(actor.platformRole, tenantRole).has(permission);
  }

  assertPlatformAdmin(actor: AuthenticatedUser): void {
    if (actor.platformRole !== PlatformRole.SUPER_ADMIN) {
      throw new ForbiddenException('Platform Administrator privileges required');
    }
  }

  /**
   * Validates optional cafeId and branchId filters against the authorized tenantId.
   * Never trusts client-supplied resource identifiers without ownership verification.
   */
  async resolveOwnerScope(
    tenantId: string,
    filters?: { cafeId?: string; branchId?: string },
  ): Promise<ResolvedOwnerScope> {
    let validatedCafeId: string | undefined;
    let validatedBranchId: string | undefined;

    if (filters?.cafeId) {
      const cafe = await this.prisma.cafe.findFirst({
        where: { id: filters.cafeId, tenantId, deletedAt: null },
        select: { id: true },
      });
      if (!cafe) {
        throw new NotFoundException('Cafe not found in this tenant');
      }
      validatedCafeId = cafe.id;
    }

    if (filters?.branchId) {
      const branch = await this.prisma.branch.findFirst({
        where: {
          id: filters.branchId,
          tenantId,
          deletedAt: null,
          ...(validatedCafeId ? { cafeId: validatedCafeId } : {}),
        },
        select: { id: true, cafeId: true },
      });
      if (!branch) {
        throw new NotFoundException(
          validatedCafeId
            ? 'Branch not found in the specified cafe'
            : 'Branch not found in this tenant',
        );
      }
      validatedBranchId = branch.id;
      validatedCafeId = validatedCafeId ?? branch.cafeId;
    }

    return {
      tenantId,
      cafeId: validatedCafeId,
      branchId: validatedBranchId,
    };
  }

  /**
   * Resolves authorized branch scope for manager dashboard endpoints.
   * - Branch-assigned MANAGER is strictly locked to staffBranchId (any mismatched requestedBranchId -> 403).
   * - Tenant-wide MANAGER, OWNER, or SUPER_ADMIN can inspect a specific validated branchId or all tenant branches.
   * - CASHIER is always denied (403).
   */
  async resolveManagerScope(
    actor: AuthenticatedUser,
    tenantId: string,
    tenantRole: TenantRole | 'SUPER_ADMIN',
    staffBranchId: string | null | undefined,
    requestedBranchId?: string,
  ): Promise<ResolvedManagerScope> {
    if (
      actor.platformRole !== PlatformRole.SUPER_ADMIN &&
      tenantRole !== 'SUPER_ADMIN' &&
      tenantRole !== TenantRole.OWNER &&
      tenantRole !== TenantRole.MANAGER
    ) {
      throw new ForbiddenException(
        'Manager or Owner privileges are required to access manager dashboards',
      );
    }

    if (tenantRole === TenantRole.MANAGER && staffBranchId) {
      if (requestedBranchId && requestedBranchId !== staffBranchId) {
        throw new ForbiddenException(
          'Branch manager is not authorized to access other branches',
        );
      }

      const assignedBranch = await this.prisma.branch.findFirst({
        where: { id: staffBranchId, tenantId, deletedAt: null },
        select: { id: true, cafeId: true },
      });

      if (!assignedBranch) {
        throw new ForbiddenException('Assigned branch not found in this tenant');
      }

      return {
        tenantId,
        branchId: assignedBranch.id,
        cafeId: assignedBranch.cafeId,
        isBranchLocked: true,
      };
    }

    if (requestedBranchId) {
      const branch = await this.prisma.branch.findFirst({
        where: { id: requestedBranchId, tenantId, deletedAt: null },
        select: { id: true, cafeId: true },
      });
      if (!branch) {
        throw new NotFoundException('Branch not found in this tenant');
      }
      return {
        tenantId,
        branchId: branch.id,
        cafeId: branch.cafeId,
        isBranchLocked: false,
      };
    }

    return {
      tenantId,
      branchId: undefined,
      cafeId: undefined,
      isBranchLocked: false,
    };
  }
}
