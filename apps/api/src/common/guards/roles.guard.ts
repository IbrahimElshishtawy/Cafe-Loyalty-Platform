import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PlatformRole, TenantRole } from '@prisma/client';
import {
  PLATFORM_ROLES_KEY,
  TENANT_ROLES_KEY,
} from '../decorators/roles.decorator';
import { AuthenticatedUser } from '../decorators/current-user.decorator';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredPlatformRoles = this.reflector.getAllAndOverride<
      PlatformRole[]
    >(PLATFORM_ROLES_KEY, [context.getHandler(), context.getClass()]);

    const requiredTenantRoles = this.reflector.getAllAndOverride<TenantRole[]>(
      TENANT_ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!requiredPlatformRoles?.length && !requiredTenantRoles?.length) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const user = request.user as AuthenticatedUser | undefined;

    if (!user) {
      throw new ForbiddenException('Authentication required');
    }

    if (user.platformRole === PlatformRole.SUPER_ADMIN) {
      return true;
    }

    if (
      requiredPlatformRoles?.length &&
      !requiredPlatformRoles.includes(user.platformRole)
    ) {
      throw new ForbiddenException('Insufficient platform permissions');
    }

    if (requiredTenantRoles?.length) {
      const tenantRole = request.tenantRole as TenantRole | undefined;
      if (!tenantRole || !requiredTenantRoles.includes(tenantRole)) {
        throw new ForbiddenException('Insufficient tenant role permissions');
      }
    }

    return true;
  }
}
