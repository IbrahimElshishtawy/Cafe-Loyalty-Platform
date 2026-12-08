import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  BranchStatus,
  CafeStatus,
  PlatformRole,
  TenantMemberStatus,
  TenantRole,
  TenantStatus,
} from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { AuthenticatedUser } from '../decorators/current-user.decorator';

@Injectable()
export class StaffAuthorizationService {
  constructor(private readonly prisma: PrismaService) {}

  async assertBranchAccess(
    actor: AuthenticatedUser,
    tenantId: string,
    staffRole: TenantRole | 'SUPER_ADMIN',
    staffBranchId: string | null | undefined,
    targetBranchId: string,
    options?: { requireActive?: boolean },
  ) {
    const requireActive = options?.requireActive ?? true;

    const branch = await this.prisma.branch.findFirst({
      where: { id: targetBranchId, tenantId, deletedAt: null },
      include: { cafe: true },
    });

    if (!branch) {
      throw new NotFoundException('Branch not found in this tenant');
    }

    if (
      requireActive &&
      (branch.status !== BranchStatus.ACTIVE ||
        branch.cafe.deletedAt ||
        branch.cafe.status !== CafeStatus.ACTIVE)
    ) {
      throw new ForbiddenException('Branch or cafe is currently inactive');
    }

    if (
      actor.platformRole === PlatformRole.SUPER_ADMIN ||
      staffRole === 'SUPER_ADMIN' ||
      staffRole === TenantRole.OWNER
    ) {
      return branch;
    }

    if (staffRole === TenantRole.CASHIER) {
      if (!staffBranchId || staffBranchId !== branch.id) {
        throw new ForbiddenException(
          'Cashier is not authorized to operate at this branch',
        );
      }
      return branch;
    }

    if (staffRole === TenantRole.MANAGER) {
      if (staffBranchId && staffBranchId !== branch.id) {
        throw new ForbiddenException(
          'Branch manager is not authorized to operate at this branch',
        );
      }
      return branch;
    }

    throw new ForbiddenException('Insufficient permissions for this branch');
  }

  async assertCafeAccess(
    actor: AuthenticatedUser,
    tenantId: string,
    staffRole: TenantRole | 'SUPER_ADMIN',
    staffBranchId: string | null | undefined,
    targetCafeId: string,
    options?: { requireActive?: boolean },
  ) {
    const requireActive = options?.requireActive ?? false;
    const cafe = await this.prisma.cafe.findFirst({
      where: { id: targetCafeId, tenantId, deletedAt: null },
      select: { id: true, name: true, status: true },
    });

    if (!cafe) {
      throw new NotFoundException('Cafe not found in this tenant');
    }

    if (requireActive && cafe.status !== CafeStatus.ACTIVE) {
      throw new ForbiddenException('Cafe is currently inactive or suspended');
    }

    if (
      actor.platformRole === PlatformRole.SUPER_ADMIN ||
      staffRole === 'SUPER_ADMIN' ||
      staffRole === TenantRole.OWNER
    ) {
      return cafe;
    }

    if (staffRole === TenantRole.CASHIER) {
      if (!staffBranchId) {
        throw new ForbiddenException(
          'Cashier must be assigned to a branch to access cafe resources',
        );
      }
      const assignedBranch = await this.prisma.branch.findFirst({
        where: { id: staffBranchId, tenantId, deletedAt: null },
        select: { cafeId: true },
      });
      if (!assignedBranch || assignedBranch.cafeId !== cafe.id) {
        throw new ForbiddenException(
          'Cashier is not authorized to access this cafe',
        );
      }
      return cafe;
    }

    if (staffRole === TenantRole.MANAGER) {
      if (staffBranchId) {
        const assignedBranch = await this.prisma.branch.findFirst({
          where: { id: staffBranchId, tenantId, deletedAt: null },
          select: { cafeId: true },
        });
        if (!assignedBranch || assignedBranch.cafeId !== cafe.id) {
          throw new ForbiddenException(
            'Branch manager is not authorized to access this cafe',
          );
        }
      }
      return cafe;
    }

    throw new ForbiddenException('Insufficient permissions for this cafe');
  }

  /**
   * Resolves and verifies active staff membership AND active tenant status for
   * hybrid customer/staff endpoints that do not use TenantIsolationGuard (AUD-007).
   */
  async resolveActiveStaffForTenant(
    actor: AuthenticatedUser,
    tenantId: string,
  ): Promise<{ role: TenantRole | 'SUPER_ADMIN'; branchId: string | null } | null> {
    const tenant = await this.prisma.tenant.findFirst({
      where: { id: tenantId, deletedAt: null },
      select: { id: true, status: true },
    });

    if (
      !tenant ||
      (tenant.status !== TenantStatus.ACTIVE &&
        tenant.status !== TenantStatus.TRIAL)
    ) {
      return null;
    }

    if (actor.platformRole === PlatformRole.SUPER_ADMIN) {
      return { role: 'SUPER_ADMIN', branchId: null };
    }

    const member = await this.prisma.tenantMember.findUnique({
      where: {
        tenantId_userId: { tenantId: tenant.id, userId: actor.id },
      },
      select: { role: true, status: true, branchId: true },
    });

    if (!member || member.status !== TenantMemberStatus.ACTIVE) {
      return null;
    }

    return { role: member.role, branchId: member.branchId };
  }

  /**
   * Returns the single cafeId a branch-scoped staff member is permitted to see,
   * or null if the actor has tenant-wide cafe visibility (OWNER / tenant-wide MANAGER / SUPER_ADMIN).
   */
  async resolveAuthorizedCafeId(
    actor: AuthenticatedUser,
    tenantId: string,
    staffRole: TenantRole | 'SUPER_ADMIN',
    staffBranchId: string | null | undefined,
  ): Promise<string | null> {
    if (
      actor.platformRole === PlatformRole.SUPER_ADMIN ||
      staffRole === 'SUPER_ADMIN' ||
      staffRole === TenantRole.OWNER
    ) {
      return null;
    }

    if (staffRole === TenantRole.CASHIER) {
      if (!staffBranchId) {
        throw new ForbiddenException(
          'Cashier must be assigned to a branch to access cafe resources',
        );
      }
      const assignedBranch = await this.prisma.branch.findFirst({
        where: { id: staffBranchId, tenantId, deletedAt: null },
        select: { cafeId: true },
      });
      if (!assignedBranch) {
        throw new ForbiddenException('Assigned branch not found in this tenant');
      }
      return assignedBranch.cafeId;
    }

    if (staffRole === TenantRole.MANAGER) {
      if (!staffBranchId) {
        return null;
      }
      const assignedBranch = await this.prisma.branch.findFirst({
        where: { id: staffBranchId, tenantId, deletedAt: null },
        select: { cafeId: true },
      });
      if (!assignedBranch) {
        throw new ForbiddenException('Assigned branch not found in this tenant');
      }
      return assignedBranch.cafeId;
    }

    throw new ForbiddenException('Insufficient permissions for cafe resources');
  }

  /**
   * Ensures caller has tenant-wide management authority (OWNER, SUPER_ADMIN, or
   * tenant-wide MANAGER without a branch restriction). Rejects branch-assigned MANAGERs.
   */
  assertTenantWideManagement(
    actor: AuthenticatedUser,
    staffRole: TenantRole | 'SUPER_ADMIN',
    staffBranchId: string | null | undefined,
    actionDescription = 'perform cafe-level management actions',
  ): void {
    if (
      actor.platformRole === PlatformRole.SUPER_ADMIN ||
      staffRole === 'SUPER_ADMIN' ||
      staffRole === TenantRole.OWNER
    ) {
      return;
    }

    if (staffRole === TenantRole.MANAGER && !staffBranchId) {
      return;
    }

    throw new ForbiddenException(
      `Branch-scoped staff are not authorized to ${actionDescription}`,
    );
  }

  /**
   * Ensures caller is OWNER or SUPER_ADMIN (explicitly rejects tenant-wide
   * MANAGER, branch-locked MANAGER, CASHIER, and USER).
   */
  assertOwnerOrPlatformAdmin(
    actor: AuthenticatedUser,
    staffRole: TenantRole | 'SUPER_ADMIN',
    actionDescription = 'perform owner-only actions',
  ): void {
    if (
      actor.platformRole === PlatformRole.SUPER_ADMIN ||
      staffRole === 'SUPER_ADMIN' ||
      staffRole === TenantRole.OWNER
    ) {
      return;
    }

    throw new ForbiddenException(
      `Only tenant owners are authorized to ${actionDescription}`,
    );
  }
}

export async function runWithTxRetry<T>(
  fn: () => Promise<T>,
  maxRetries = 2,
): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (error: any) {
      const code = error?.code ?? error?.meta?.code;
      const isRetryable = code === '40P01' || code === '40001' || code === 'P2034';
      if (!isRetryable || attempt >= maxRetries) {
        if (isRetryable) {
          throw new ConflictException(
            'Concurrent database modification detected; please retry',
          );
        }
        throw error;
      }
      attempt++;
      const jitterMs = 25 + Math.floor(Math.random() * 50);
      await new Promise((resolve) => setTimeout(resolve, jitterMs));
    }
  }
}
