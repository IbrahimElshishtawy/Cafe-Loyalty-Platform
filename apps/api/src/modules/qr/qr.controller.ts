import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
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
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { TenantRoles } from '../../common/decorators/roles.decorator';
import { TenantId } from '../../common/decorators/tenant-id.decorator';
import { RolesGuard } from '../../common/guards/roles.guard';
import { TenantIsolationGuard } from '../../common/guards/tenant-isolation.guard';
import { ResolveCustomerQrDto } from './dto/qr.dto';
import { QrService } from './qr.service';

@ApiTags('QR')
@ApiBearerAuth()
@Throttle({ default: { limit: 30, ttl: 60000 } })
@Controller('qr')
export class QrController {
  constructor(private readonly qrService: QrService) {}

  @Get('me')
  @ApiOperation({
    summary: 'Get (or lazily issue) the authenticated customer static QR code',
  })
  getMyQr(@CurrentUser() user: AuthenticatedUser) {
    return this.qrService.getOrCreateCustomerQr(user.id);
  }

  @Post('me/reissue')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Revoke previous customer QR and issue a new static QR code',
  })
  reissueMyQr(@CurrentUser() user: AuthenticatedUser) {
    return this.qrService.reissueCustomerQr(user.id, user.id);
  }

  @Get('branches/:branchId')
  @UseGuards(TenantIsolationGuard, RolesGuard)
  @TenantRoles(TenantRole.OWNER, TenantRole.MANAGER, TenantRole.CASHIER)
  @ApiHeader({ name: 'X-Tenant-Id', required: true })
  @ApiOperation({
    summary: 'Get active branch static QR code (strictly read-only; returns 404 if missing or revoked)',
  })
  getBranchQr(
    @TenantId() tenantId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: any,
  ) {
    return this.qrService.getBranchQr(
      tenantId,
      branchId,
      user,
      req.tenantRole,
      req.staffBranchId,
    );
  }

  @Post('branches/:branchId/reissue')
  @HttpCode(HttpStatus.OK)
  @UseGuards(TenantIsolationGuard, RolesGuard)
  @TenantRoles(TenantRole.OWNER, TenantRole.MANAGER)
  @ApiHeader({ name: 'X-Tenant-Id', required: true })
  @ApiOperation({
    summary: 'Revoke and reissue a branch static QR code',
  })
  reissueBranchQr(
    @TenantId() tenantId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: any,
  ) {
    return this.qrService.reissueBranchQr(
      tenantId,
      branchId,
      user,
      req.tenantRole,
      req.staffBranchId,
    );
  }

  @Post('branches/:branchId/revoke')
  @HttpCode(HttpStatus.OK)
  @UseGuards(TenantIsolationGuard, RolesGuard)
  @TenantRoles(TenantRole.OWNER, TenantRole.MANAGER)
  @ApiHeader({ name: 'X-Tenant-Id', required: true })
  @ApiOperation({
    summary: 'Revoke a branch static QR code without reissuing',
  })
  revokeBranchQr(
    @TenantId() tenantId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: any,
  ) {
    return this.qrService.revokeBranchQr(
      tenantId,
      branchId,
      user,
      req.tenantRole,
      req.staffBranchId,
    );
  }

  @Post('resolve-customer')
  @HttpCode(HttpStatus.OK)
  @UseGuards(TenantIsolationGuard, RolesGuard)
  @TenantRoles(TenantRole.OWNER, TenantRole.MANAGER, TenantRole.CASHIER)
  @ApiHeader({ name: 'X-Tenant-Id', required: true })
  @ApiOperation({
    summary: 'Resolve a customer static QR code (authorized cashier/staff only)',
  })
  resolveCustomerQr(
    @TenantId() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ResolveCustomerQrDto,
    @Req() req: any,
  ) {
    return this.qrService.resolveCustomerQrForCashier(
      tenantId,
      user,
      req.tenantRole,
      req.staffBranchId,
      dto,
    );
  }
}
