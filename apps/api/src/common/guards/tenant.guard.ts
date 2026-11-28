import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { PlatformRole, TenantMemberStatus, TenantStatus } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { AuthenticatedUser } from '../decorators/current-user.decorator';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class TenantGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const user: AuthenticatedUser | undefined = request.user;

    if (!user) {
      throw new ForbiddenException('Authentication required');
    }

    const headerTenantId = request.headers['x-tenant-id'];
    const tenantId =
      typeof headerTenantId === 'string'
        ? headerTenantId.trim()
        : request.params?.tenantId;

    if (!tenantId) {
      throw new BadRequestException('X-Tenant-Id header is required');
    }

    if (!UUID_REGEX.test(tenantId)) {
      throw new BadRequestException('Invalid X-Tenant-Id format');
    }

    const tenant = await this.prisma.tenant.findFirst({
      where: {
        id: tenantId,
        deletedAt: null,
      },
    });

    if (!tenant) {
      throw new ForbiddenException('Tenant not found or inaccessible');
    }

    if (
      tenant.status !== TenantStatus.ACTIVE &&
      tenant.status !== TenantStatus.TRIAL &&
      user.platformRole !== PlatformRole.SUPER_ADMIN
    ) {
      throw new ForbiddenException('Tenant account is suspended or inactive');
    }

    if (user.platformRole === PlatformRole.SUPER_ADMIN) {
      request.tenantId = tenant.id;
      request.user.tenantId = tenant.id;
      return true;
    }

    const member = await this.prisma.tenantMember.findUnique({
      where: {
        tenantId_userId: {
          tenantId: tenant.id,
          userId: user.id,
        },
      },
    });

    if (!member || member.status !== TenantMemberStatus.ACTIVE) {
      throw new ForbiddenException('You do not have access to this tenant');
    }

    request.tenantId = tenant.id;
    request.user.tenantId = tenant.id;
    request.user.tenantRole = member.role;
    return true;
  }
}
