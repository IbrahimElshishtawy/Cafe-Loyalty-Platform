import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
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
import { PaginationQueryDto } from '../../common/dto/pagination.dto';
import { RolesGuard } from '../../common/guards/roles.guard';
import { TenantIsolationGuard } from '../../common/guards/tenant-isolation.guard';
import {
  CreateRewardDto,
  ListRedemptionsQueryDto,
  RedeemRewardDto,
  UpdateRewardDto,
  ValidateRedemptionDto,
} from './dto/reward.dto';
import { RewardsService } from './rewards.service';

@ApiTags('Rewards & Redemptions')
@ApiBearerAuth()
@Controller('rewards')
export class RewardsController {
  constructor(private readonly rewardsService: RewardsService) {}

  @Post()
  @UseGuards(TenantIsolationGuard, RolesGuard)
  @TenantRoles(TenantRole.OWNER, TenantRole.MANAGER)
  @ApiHeader({ name: 'X-Tenant-Id', required: true })
  @ApiOperation({ summary: 'Create a cafe-specific loyalty reward' })
  createReward(
    @TenantId() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateRewardDto,
  ) {
    return this.rewardsService.createReward(tenantId, user.id, dto);
  }

  @Get('cafe/:cafeId')
  @UseGuards(TenantIsolationGuard, RolesGuard)
  @TenantRoles(TenantRole.OWNER, TenantRole.MANAGER, TenantRole.CASHIER)
  @ApiHeader({ name: 'X-Tenant-Id', required: true })
  @ApiOperation({ summary: 'List rewards for a cafe (tenant-isolated)' })
  listCafeRewards(
    @TenantId() tenantId: string,
    @Param('cafeId', ParseUUIDPipe) cafeId: string,
    @Query() query: PaginationQueryDto,
  ) {
    return this.rewardsService.listCafeRewards(tenantId, cafeId, query);
  }

  @Patch(':rewardId')
  @UseGuards(TenantIsolationGuard, RolesGuard)
  @TenantRoles(TenantRole.OWNER, TenantRole.MANAGER)
  @ApiHeader({ name: 'X-Tenant-Id', required: true })
  @ApiOperation({ summary: 'Update or deactivate a cafe reward' })
  updateReward(
    @TenantId() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('rewardId', ParseUUIDPipe) rewardId: string,
    @Body() dto: UpdateRewardDto,
  ) {
    return this.rewardsService.updateReward(tenantId, user.id, rewardId, dto);
  }

  @Get('available/cafe/:cafeId')
  @ApiOperation({
    summary:
      'List active rewards and eligibility for the authenticated customer at one cafe',
  })
  listAvailableForCustomer(
    @CurrentUser() user: AuthenticatedUser,
    @Param('cafeId', ParseUUIDPipe) cafeId: string,
  ) {
    return this.rewardsService.listAvailableRewardsForCustomer(user.id, cafeId);
  }

  @Post('redemptions/validate')
  @HttpCode(HttpStatus.OK)
  @UseGuards(TenantIsolationGuard, RolesGuard)
  @TenantRoles(TenantRole.OWNER, TenantRole.MANAGER, TenantRole.CASHIER)
  @ApiHeader({ name: 'X-Tenant-Id', required: true })
  @ApiOperation({ summary: 'Validate whether a customer can redeem a reward' })
  validateRedemption(
    @TenantId() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ValidateRedemptionDto,
    @Req() req: any,
  ) {
    return this.rewardsService.validateRedemption(
      tenantId,
      user,
      req.tenantRole,
      req.staffBranchId,
      dto,
    );
  }

  @Post('redeem')
  @UseGuards(TenantIsolationGuard, RolesGuard)
  @TenantRoles(TenantRole.OWNER, TenantRole.MANAGER, TenantRole.CASHIER)
  @ApiHeader({ name: 'X-Tenant-Id', required: true })
  @ApiOperation({
    summary:
      'Atomically redeem a cafe reward (idempotent & concurrency-safe)',
  })
  redeemReward(
    @TenantId() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: RedeemRewardDto,
    @Req() req: any,
  ) {
    return this.rewardsService.redeemReward(
      tenantId,
      user,
      req.tenantRole,
      req.staffBranchId,
      dto,
    );
  }

  @Get('redemptions/me')
  @ApiOperation({ summary: 'List authenticated customer redemption history' })
  listMyRedemptions(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListRedemptionsQueryDto,
  ) {
    return this.rewardsService.listMyRedemptions(user.id, query);
  }

  @Get('redemptions/cafe/:cafeId')
  @UseGuards(TenantIsolationGuard, RolesGuard)
  @TenantRoles(TenantRole.OWNER, TenantRole.MANAGER, TenantRole.CASHIER)
  @ApiHeader({ name: 'X-Tenant-Id', required: true })
  @ApiOperation({ summary: 'List cafe redemption history (tenant-isolated)' })
  listCafeRedemptions(
    @TenantId() tenantId: string,
    @Param('cafeId', ParseUUIDPipe) cafeId: string,
    @Query() query: PaginationQueryDto,
  ) {
    return this.rewardsService.listCafeRedemptions(tenantId, cafeId, query);
  }
}
