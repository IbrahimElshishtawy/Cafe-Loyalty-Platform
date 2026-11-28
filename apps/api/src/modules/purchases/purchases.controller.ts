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
import { TenantRole } from '@prisma/client';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { TenantRoles } from '../../common/decorators/roles.decorator';
import { TenantId } from '../../common/decorators/tenant-id.decorator';
import { RolesGuard } from '../../common/guards/roles.guard';
import { TenantIsolationGuard } from '../../common/guards/tenant-isolation.guard';
import {
  CreatePurchaseDto,
  ListPurchasesQueryDto,
  RefundPurchaseDto,
} from './dto/purchase.dto';
import { PurchasesService } from './purchases.service';

@ApiTags('Purchases')
@ApiBearerAuth()
@Controller('purchases')
export class PurchasesController {
  constructor(private readonly purchasesService: PurchasesService) {}

  @Post()
  @UseGuards(TenantIsolationGuard, RolesGuard)
  @TenantRoles(TenantRole.OWNER, TenantRole.MANAGER, TenantRole.CASHIER)
  @ApiHeader({ name: 'X-Tenant-Id', required: true })
  @ApiOperation({
    summary:
      'Record a customer purchase and atomically apply the cafe independent loyalty program',
  })
  createPurchase(
    @TenantId() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreatePurchaseDto,
    @Req() req: any,
  ) {
    return this.purchasesService.createPurchase(
      tenantId,
      user,
      req.tenantRole,
      req.staffBranchId,
      dto,
    );
  }

  @Get('me')
  @ApiOperation({ summary: 'List authenticated customer purchase history' })
  listMyPurchases(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListPurchasesQueryDto,
  ) {
    return this.purchasesService.listMyPurchases(user.id, query);
  }

  @Get('cafe/:cafeId')
  @UseGuards(TenantIsolationGuard, RolesGuard)
  @TenantRoles(TenantRole.OWNER, TenantRole.MANAGER, TenantRole.CASHIER)
  @ApiHeader({ name: 'X-Tenant-Id', required: true })
  @ApiOperation({ summary: 'List cafe purchases with pagination (tenant-isolated)' })
  listCafePurchases(
    @TenantId() tenantId: string,
    @Param('cafeId', ParseUUIDPipe) cafeId: string,
    @Query() query: ListPurchasesQueryDto,
  ) {
    return this.purchasesService.listCafePurchases(tenantId, cafeId, query);
  }

  @Get(':purchaseId')
  @ApiOperation({ summary: 'Get purchase details and loyalty calculation snapshot' })
  getPurchaseById(
    @Param('purchaseId', ParseUUIDPipe) purchaseId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Headers('x-tenant-id') headerTenantId?: string,
  ) {
    return this.purchasesService.getPurchaseById(
      purchaseId,
      user,
      headerTenantId,
    );
  }

  @Post(':purchaseId/refund')
  @HttpCode(HttpStatus.OK)
  @UseGuards(TenantIsolationGuard, RolesGuard)
  @TenantRoles(TenantRole.OWNER, TenantRole.MANAGER)
  @ApiHeader({ name: 'X-Tenant-Id', required: true })
  @ApiOperation({
    summary:
      'Refund a completed purchase and append atomic loyalty reversal entries (OWNER/MANAGER only)',
  })
  refundPurchase(
    @TenantId() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('purchaseId', ParseUUIDPipe) purchaseId: string,
    @Body() dto: RefundPurchaseDto,
  ) {
    return this.purchasesService.refundPurchase(
      tenantId,
      user.id,
      purchaseId,
      dto,
    );
  }
}
