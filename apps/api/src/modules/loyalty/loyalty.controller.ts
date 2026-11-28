import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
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
import { PaginationQueryDto } from '../../common/dto/pagination.dto';
import { RolesGuard } from '../../common/guards/roles.guard';
import { TenantIsolationGuard } from '../../common/guards/tenant-isolation.guard';
import {
  CreateLoyaltyProgramDto,
  UpdateLoyaltyProgramDto,
  UpdateLoyaltyProgramStatusDto,
} from './dto/loyalty.dto';
import { LoyaltyService } from './loyalty.service';

@ApiTags('Loyalty')
@ApiBearerAuth()
@Controller('loyalty')
export class LoyaltyController {
  constructor(private readonly loyaltyService: LoyaltyService) {}

  @Post('programs')
  @UseGuards(TenantIsolationGuard, RolesGuard)
  @TenantRoles(TenantRole.OWNER, TenantRole.MANAGER)
  @ApiHeader({ name: 'X-Tenant-Id', required: true })
  @ApiOperation({ summary: 'Create an independent loyalty program for a cafe' })
  createProgram(
    @TenantId() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateLoyaltyProgramDto,
  ) {
    return this.loyaltyService.createProgram(tenantId, user.id, dto);
  }

  @Get('programs/cafe/:cafeId')
  @UseGuards(TenantIsolationGuard, RolesGuard)
  @TenantRoles(TenantRole.OWNER, TenantRole.MANAGER, TenantRole.CASHIER)
  @ApiHeader({ name: 'X-Tenant-Id', required: true })
  @ApiOperation({ summary: 'Get cafe loyalty programs and version history' })
  getCafePrograms(
    @TenantId() tenantId: string,
    @Param('cafeId', ParseUUIDPipe) cafeId: string,
  ) {
    return this.loyaltyService.getCafePrograms(tenantId, cafeId);
  }

  @Patch('programs/:programId')
  @UseGuards(TenantIsolationGuard, RolesGuard)
  @TenantRoles(TenantRole.OWNER, TenantRole.MANAGER)
  @ApiHeader({ name: 'X-Tenant-Id', required: true })
  @ApiOperation({
    summary: 'Update cafe loyalty program configuration or type (versioned)',
  })
  updateProgram(
    @TenantId() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('programId', ParseUUIDPipe) programId: string,
    @Body() dto: UpdateLoyaltyProgramDto,
  ) {
    return this.loyaltyService.updateProgram(tenantId, user.id, programId, dto);
  }

  @Patch('programs/:programId/status')
  @UseGuards(TenantIsolationGuard, RolesGuard)
  @TenantRoles(TenantRole.OWNER, TenantRole.MANAGER)
  @ApiHeader({ name: 'X-Tenant-Id', required: true })
  @ApiOperation({ summary: 'Activate, deactivate, or archive a loyalty program' })
  updateProgramStatus(
    @TenantId() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('programId', ParseUUIDPipe) programId: string,
    @Body() dto: UpdateLoyaltyProgramStatusDto,
  ) {
    return this.loyaltyService.updateProgramStatus(
      tenantId,
      user.id,
      programId,
      dto,
    );
  }

  @Get('status/cafe/:cafeId')
  @ApiOperation({
    summary:
      'Get authenticated customer loyalty status (points, visits, spending) isolated to one cafe',
  })
  getMyStatusForCafe(
    @CurrentUser() user: AuthenticatedUser,
    @Param('cafeId', ParseUUIDPipe) cafeId: string,
  ) {
    return this.loyaltyService.getCustomerLoyaltyStatusForCafe(user.id, cafeId);
  }

  @Get('transactions/cafe/:cafeId')
  @ApiOperation({
    summary:
      'Get authenticated customer append-only points ledger & progress history for one cafe',
  })
  getMyHistoryForCafe(
    @CurrentUser() user: AuthenticatedUser,
    @Param('cafeId', ParseUUIDPipe) cafeId: string,
    @Query() query: PaginationQueryDto,
  ) {
    return this.loyaltyService.getCustomerLoyaltyHistoryForCafe(
      user.id,
      cafeId,
      query,
    );
  }

  @Get('customers/:customerId/cafe/:cafeId')
  @UseGuards(TenantIsolationGuard, RolesGuard)
  @TenantRoles(TenantRole.OWNER, TenantRole.MANAGER, TenantRole.CASHIER)
  @ApiHeader({ name: 'X-Tenant-Id', required: true })
  @ApiOperation({
    summary: 'Get a customer loyalty status for a specific cafe (staff only)',
  })
  getCustomerStatusForStaff(
    @TenantId() tenantId: string,
    @Param('cafeId', ParseUUIDPipe) cafeId: string,
    @Param('customerId', ParseUUIDPipe) customerId: string,
  ) {
    return this.loyaltyService.getCustomerLoyaltyStatusForStaff(
      tenantId,
      cafeId,
      customerId,
    );
  }
}
