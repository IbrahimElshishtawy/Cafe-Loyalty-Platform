import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Ip,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { Public } from '../../common/decorators/roles.decorator';
import {
  CUSTOMER_SESSION_COOKIE_NAME,
  clearCustomerSessionCookies,
  parseCookies,
  setCustomerSessionCookies,
} from '../../common/utilities/cookie.util';
import { CustomerAuthService } from './customer-auth.service';
import {
  CreatePreSessionDto,
  CustomerLogoutDto,
  RegisterAnonymousCustomerDto,
} from './dto/customer-auth.dto';

@ApiTags('Customer Anonymous Auth')
@Controller('customer-auth')
export class CustomerAuthController {
  constructor(private readonly customerAuthService: CustomerAuthService) {}

  @Public()
  @Post('pre-session')
  @HttpCode(HttpStatus.OK)
  @Throttle({
    default: {
      limit: () => Number(process.env.THROTTLE_CUSTOMER_PRESESSION_LIMIT || 30),
      ttl: () => Number(process.env.THROTTLE_CUSTOMER_PRESESSION_TTL_MS || 60000),
    },
  })
  @ApiOperation({
    summary:
      'Create or reuse a temporary pre-registration session cookie before check-in',
  })
  async createPreSession(
    @Body() dto: CreatePreSessionDto,
    @Ip() ip: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const existingToken = parseCookies(req.headers.cookie)[
      CUSTOMER_SESSION_COOKIE_NAME
    ];
    const result = await this.customerAuthService.createOrReusePreSession(
      dto,
      existingToken,
      ip,
      req.headers['user-agent'],
    );

    if (result.sessionToken) {
      setCustomerSessionCookies(res, result.sessionToken, result.maxAgeMs);
    }

    return {
      isPreSession: result.session.isPreSession,
      displayName: result.session.displayName,
      expiresAt: result.session.expiresAt,
    };
  }

  @Public()
  @Post('register')
  @Throttle({
    default: {
      limit: () => Number(process.env.THROTTLE_CUSTOMER_REGISTER_LIMIT || 10),
      ttl: () => Number(process.env.THROTTLE_CUSTOMER_REGISTER_TTL_MS || 60000),
    },
  })
  @ApiOperation({
    summary:
      'Register an anonymous customer with display name only (HttpOnly session cookie)',
  })
  async register(
    @Body() dto: RegisterAnonymousCustomerDto,
    @Ip() ip: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const existingToken = parseCookies(req.headers.cookie)[
      CUSTOMER_SESSION_COOKIE_NAME
    ];
    const result = await this.customerAuthService.registerAnonymous(
      dto,
      existingToken,
      ip,
      req.headers['user-agent'],
    );

    if (result.sessionToken) {
      setCustomerSessionCookies(res, result.sessionToken, result.maxAgeMs);
    }

    return {
      idempotentReplay: result.idempotentReplay,
      customer: result.customer,
      expiresAt: result.expiresAt,
    };
  }

  @Public()
  @Post('rotate')
  @HttpCode(HttpStatus.OK)
  @Throttle({
    default: {
      limit: () => Number(process.env.THROTTLE_CUSTOMER_ROTATE_LIMIT || 30),
      ttl: () => Number(process.env.THROTTLE_CUSTOMER_ROTATE_TTL_MS || 60000),
    },
  })
  @ApiOperation({
    summary:
      'Rotate anonymous customer session token (with family-scoped reuse detection)',
  })
  async rotate(
    @Ip() ip: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const existingToken = parseCookies(req.headers.cookie)[
      CUSTOMER_SESSION_COOKIE_NAME
    ];
    const result = await this.customerAuthService.rotateSession(
      existingToken,
      ip,
      req.headers['user-agent'],
    );

    setCustomerSessionCookies(res, result.sessionToken, result.maxAgeMs);

    return {
      isPreSession: result.isPreSession,
      customer: result.customer,
      expiresAt: result.expiresAt,
    };
  }

  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Revoke anonymous customer session and clear cookies' })
  async logout(
    @Body() dto: CustomerLogoutDto,
    @Ip() ip: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const existingToken = parseCookies(req.headers.cookie)[
      CUSTOMER_SESSION_COOKIE_NAME
    ];
    const result = await this.customerAuthService.logout(existingToken, dto, ip);
    clearCustomerSessionCookies(res);
    return result;
  }

  @Public()
  @Get('session')
  @ApiOperation({
    summary: 'Inspect current anonymous customer session state without exposing credentials',
  })
  async session(@Req() req: Request) {
    const existingToken = parseCookies(req.headers.cookie)[
      CUSTOMER_SESSION_COOKIE_NAME
    ];
    return this.customerAuthService.getSessionState(existingToken);
  }
}
