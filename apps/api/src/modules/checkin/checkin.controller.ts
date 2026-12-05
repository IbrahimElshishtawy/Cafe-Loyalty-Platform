import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Ip,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiHeader,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { TenantRole } from '@prisma/client';
import type { Request } from 'express';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { Public, TenantRoles } from '../../common/decorators/roles.decorator';
import { TenantId } from '../../common/decorators/tenant-id.decorator';
import { RolesGuard } from '../../common/guards/roles.guard';
import { TenantIsolationGuard } from '../../common/guards/tenant-isolation.guard';
import {
  CUSTOMER_SESSION_COOKIE_NAME,
  parseCookies,
} from '../../common/utilities/cookie.util';
import { CheckinService } from './checkin.service';
import {
  CreateVisitChallengeDto,
  GpsCheckinDto,
  IssueVisitPassDto,
  RedeemVisitPassDto,
  RequestFallbackQrDto,
} from './dto/checkin.dto';

@ApiTags('Check-in (QR, GPS & Cashier Fallback)')
@Controller('checkin')
export class CheckinController {
  constructor(private readonly checkinService: CheckinService) {}

  @Public()
  @Get('qr/:cafeCode/:branchCode')
  @ApiOperation({
    summary:
      'Resolve static Cafe & Branch public QR URL without secrets and return loyalty/GPS status',
  })
  resolvePublicQr(
    @Param('cafeCode') cafeCode: string,
    @Param('branchCode') branchCode: string,
  ) {
    return this.checkinService.resolvePublicQr(cafeCode, branchCode);
  }

  @Public()
  @Post('challenges')
  @Throttle({
    default: {
      limit: () => Number(process.env.THROTTLE_CHECKIN_CHALLENGE_LIMIT || 30),
      ttl: () => Number(process.env.THROTTLE_CHECKIN_CHALLENGE_TTL_MS || 60000),
    },
  })
  @ApiOperation({
    summary:
      'Create a short-lived Visit Challenge bound to the customer session and branch',
  })
  createChallenge(
    @Body() dto: CreateVisitChallengeDto,
    @Ip() ip: string,
    @Req() req: Request,
  ) {
    const rawSession = parseCookies(req.headers.cookie)[
      CUSTOMER_SESSION_COOKIE_NAME
    ];
    return this.checkinService.createChallenge(rawSession, dto, ip);
  }

  @Public()
  @Post('gps')
  @HttpCode(HttpStatus.OK)
  @Throttle({
    default: {
      limit: () => Number(process.env.THROTTLE_CHECKIN_GPS_LIMIT || 20),
      ttl: () => Number(process.env.THROTTLE_CHECKIN_GPS_TTL_MS || 60000),
    },
  })
  @ApiOperation({
    summary:
      'Verify browser GPS coordinates server-side (Haversine) and atomically record visit + points',
  })
  verifyGpsCheckin(
    @Body() dto: GpsCheckinDto,
    @Ip() ip: string,
    @Req() req: Request,
  ) {
    const rawSession = parseCookies(req.headers.cookie)[
      CUSTOMER_SESSION_COOKIE_NAME
    ];
    return this.checkinService.verifyGpsCheckin(rawSession, dto, ip);
  }

  @Public()
  @Post('fallback/qr')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Generate a temporary customer fallback QR code bound to the active session and challenge',
  })
  requestFallbackQr(
    @Body() dto: RequestFallbackQrDto,
    @Ip() ip: string,
    @Req() req: Request,
  ) {
    const rawSession = parseCookies(req.headers.cookie)[
      CUSTOMER_SESSION_COOKIE_NAME
    ];
    return this.checkinService.requestFallbackQr(rawSession, dto, ip);
  }

  @Public()
  @Get('fallback/status/:challengeId')
  @ApiOperation({
    summary:
      'Check whether an authorized cashier has issued a Visit Pass for the active challenge',
  })
  getFallbackStatus(
    @Param('challengeId', ParseUUIDPipe) challengeId: string,
    @Req() req: Request,
  ) {
    const rawSession = parseCookies(req.headers.cookie)[
      CUSTOMER_SESSION_COOKIE_NAME
    ];
    return this.checkinService.getFallbackStatus(rawSession, challengeId);
  }

  @ApiBearerAuth()
  @Post('fallback/issue-pass')
  @UseGuards(TenantIsolationGuard, RolesGuard)
  @TenantRoles(TenantRole.OWNER, TenantRole.MANAGER, TenantRole.CASHIER)
  @ApiHeader({ name: 'X-Tenant-Id', required: true })
  @ApiOperation({
    summary:
      'Cashier scans customer fallback QR and issues a single-use, branch-scoped Visit Pass',
  })
  issueVisitPass(
    @TenantId() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: IssueVisitPassDto,
    @Ip() ip: string,
    @Req() req: any,
  ) {
    return this.checkinService.issueVisitPassForCashier(
      tenantId,
      user,
      req.tenantRole,
      req.staffBranchId,
      dto,
      ip,
    );
  }

  @Public()
  @Post('fallback/redeem')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Atomically redeem a single-use, session-bound Visit Pass to record visit and award points',
  })
  redeemVisitPass(
    @Body() dto: RedeemVisitPassDto,
    @Ip() ip: string,
    @Req() req: Request,
  ) {
    const rawSession = parseCookies(req.headers.cookie)[
      CUSTOMER_SESSION_COOKIE_NAME
    ];
    return this.checkinService.redeemVisitPass(rawSession, dto, ip);
  }
}
