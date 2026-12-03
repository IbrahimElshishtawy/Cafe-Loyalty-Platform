import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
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
import { PlatformRole, TenantRole } from '@prisma/client';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import {
  PlatformRoles,
  TenantRoles,
} from '../../common/decorators/roles.decorator';
import { TenantId } from '../../common/decorators/tenant-id.decorator';
import { RolesGuard } from '../../common/guards/roles.guard';
import { TenantIsolationGuard } from '../../common/guards/tenant-isolation.guard';
import {
  CafeVisitStatsQueryDto,
  CancelVisitDto,
  ConfirmVisitDto,
  ListVisitsQueryDto,
  StartVisitDto,
} from './dto/visit.dto';
import { VisitsService } from './visits.service';

@ApiTags('Visits')
@ApiBearerAuth()
@Controller('visits')
export class VisitsController {
  constructor(private readonly visitsService: VisitsService) {}

  @Post('start')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @ApiOperation({
    summary: 'Customer scans a branch static QR to start a pending visit',
  })
  startVisit(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: StartVisitDto,
  ) {
    return this.visitsService.startVisit(user, dto);
  }

  @Post('confirm')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @UseGuards(TenantIsolationGuard, RolesGuard)
  @TenantRoles(TenantRole.OWNER, TenantRole.MANAGER, TenantRole.CASHIER)
  @ApiHeader({ name: 'X-Tenant-Id', required: true })
  @ApiOperation({
    summary: 'Cashier scans customer static QR to confirm a pending visit at this branch',
  })
  confirmVisit(
    @TenantId() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ConfirmVisitDto,
    @Req() req: any,
  ) {
    return this.visitsService.confirmVisit(
      tenantId,
      user,
      req.tenantRole,
      req.staffBranchId,
      dto,
    );
  }

  @Post(':visitId/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Cancel an eligible pending visit' })
  cancelVisit(
    @Param('visitId', ParseUUIDPipe) visitId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CancelVisitDto,
    @Headers('x-tenant-id') headerTenantId?: string,
  ) {
    return this.visitsService.cancelVisit(visitId, user, dto, headerTenantId);
  }

  @Get('me')
  @ApiOperation({
    summary: 'List current customer visits and personal visit summary',
  })
  listMyVisits(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListVisitsQueryDto,
  ) {
    return this.visitsService.listMyVisits(user.id, query);
  }

  @Get('cafe/:cafeId')
  @UseGuards(TenantIsolationGuard, RolesGuard)
  @TenantRoles(TenantRole.OWNER, TenantRole.MANAGER, TenantRole.CASHIER)
  @ApiHeader({ name: 'X-Tenant-Id', required: true })
  @ApiOperation({ summary: 'List cafe visits (strictly tenant & cafe/branch-isolated)' })
  listCafeVisits(
    @TenantId() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('cafeId', ParseUUIDPipe) cafeId: string,
    @Query() query: ListVisitsQueryDto,
    @Req() req: any,
  ) {
    return this.visitsService.listCafeVisits(
      tenantId,
      user,
      req.tenantRole,
      req.staffBranchId,
      cafeId,
      query,
    );
  }

  @Get('stats/cafe/:cafeId')
  @UseGuards(TenantIsolationGuard, RolesGuard)
  @TenantRoles(TenantRole.OWNER, TenantRole.MANAGER)
  @ApiHeader({ name: 'X-Tenant-Id', required: true })
  @ApiOperation({ summary: 'Get cafe visit statistics (tenant & cafe/branch-isolated)' })
  getCafeStats(
    @TenantId() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('cafeId', ParseUUIDPipe) cafeId: string,
    @Query() query: CafeVisitStatsQueryDto,
    @Req() req: any,
  ) {
    return this.visitsService.getCafeVisitStatistics(
      tenantId,
      user,
      req.tenantRole,
      req.staffBranchId,
      cafeId,
      query,
    );
  }

  @Get('stats/platform')
  @UseGuards(RolesGuard)
  @PlatformRoles(PlatformRole.SUPER_ADMIN)
  @ApiOperation({
    summary: 'Get platform-wide aggregate visit statistics (SUPER_ADMIN only)',
  })
  getPlatformStats() {
    return this.visitsService.getPlatformAggregateStatistics();
  }
}
