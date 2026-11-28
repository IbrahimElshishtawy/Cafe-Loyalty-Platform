import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import {
  PlatformRole,
  TenantMemberStatus,
  TenantStatus,
} from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { AuthenticatedUser } from '../decorators/current-user.decorator';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class TenantIsolationGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const user = request.user as AuthenticatedUser | undefined;

    if (!user) {
      throw new ForbiddenException('Authentication required');
    }

    const rawTenantId =
      (request.headers['x-tenant-id'] as string | undefined) ||
      (request.params?.tenantId as string | undefined);

    if (!rawTenantId || !UUID_REGEX.test(rawTenantId)) {
      throw new BadRequestException(
        'Valid x-tenant-id header (UUID) is required for tenant-scoped endpoints',
      );
    }

    const tenant = await this.prisma.tenant.findFirst({
      where: { id: rawTenantId, deletedAt: null },
      select: { id: true, status: true },
    });

    if (!tenant) {
      throw new ForbiddenException('Tenant not found or inactive');
    }

    if (
      tenant.status !== TenantStatus.ACTIVE &&
      tenant.status !== TenantStatus.TRIAL
    ) {
      throw new ForbiddenException('Tenant account is suspended or cancelled');
    }

    if (user.platformRole === PlatformRole.SUPER_ADMIN) {
      request.tenantId = tenant.id;
      request.tenantRole = 'SUPER_ADMIN';
      return true;
    }

    const membership = await this.prisma.tenantMember.findUnique({
      where: {
        tenantId_userId: {
          tenantId: tenant.id,
          userId: user.id,
        },
      },
      select: { role: true, status: true, branchId: true },
    });

    if (!membership || membership.status !== TenantMemberStatus.ACTIVE) {
      throw new ForbiddenException('You do not have access to this tenant');
    }

    request.tenantId = tenant.id;
    request.tenantRole = membership.role;
    request.staffBranchId = membership.branchId;
    return true;
  }
}
