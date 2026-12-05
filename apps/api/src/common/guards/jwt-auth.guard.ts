import {
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { UserStatus } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { AuthenticatedUser } from '../decorators/current-user.decorator';
import { IS_PUBLIC_KEY } from '../decorators/roles.decorator';
import {
  ACCESS_COOKIE_NAME,
  CUSTOMER_SESSION_COOKIE_NAME,
  parseCookies,
} from '../utilities/cookie.util';
import { sha256 } from '../utilities/crypto.util';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {
    super();
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    const req = context.switchToHttp().getRequest();
    const authHeader = req.headers?.authorization as string | undefined;
    const cookies = parseCookies(req.headers?.cookie);
    const hasJwtCredential = Boolean(
      (authHeader && authHeader.toLowerCase().startsWith('bearer ')) ||
        cookies[ACCESS_COOKIE_NAME],
    );

    if (hasJwtCredential) {
      return (await super.canActivate(context)) as boolean;
    }

    const rawCustomerToken = cookies[CUSTOMER_SESSION_COOKIE_NAME];
    if (!rawCustomerToken) {
      throw new UnauthorizedException('Authentication required');
    }

    const tokenHash = sha256(rawCustomerToken);
    const now = new Date();
    const session = await this.prisma.anonymousSession.findUnique({
      where: { tokenHash },
      include: {
        customer: {
          select: {
            id: true,
            email: true,
            phone: true,
            fullName: true,
            platformRole: true,
            status: true,
            deletedAt: true,
          },
        },
      },
    });

    if (
      !session ||
      session.revokedAt !== null ||
      session.expiresAt <= now ||
      !session.customer ||
      session.customer.deletedAt !== null ||
      session.customer.status !== UserStatus.ACTIVE
    ) {
      throw new UnauthorizedException('Invalid or expired customer session');
    }

    const authUser: AuthenticatedUser = {
      id: session.customer.id,
      email: session.customer.email,
      phone: session.customer.phone,
      fullName: session.customer.fullName,
      platformRole: session.customer.platformRole,
    };

    req.user = authUser;
    req.customerSessionId = session.id;
    return true;
  }
}
