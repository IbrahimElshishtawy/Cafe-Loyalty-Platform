import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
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
  JoinCafeDto,
  ListCafeMembersQueryDto,
  UpdateConsentDto,
  UpdateMembershipStatusDto,
} from './dto/membership.dto';
import { MembershipsService } from './memberships.service';

@ApiTags('Memberships')
@ApiBearerAuth()
@Controller('memberships')
export class MembershipsController {
  constructor(private readonly membershipsService: MembershipsService) {}

  @Post('join')
  @ApiOperation({
    summary: 'Join a cafe loyalty program (by cafeId, branchId, or branchQrCode)',
  })
  joinCafe(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: JoinCafeDto,
  ) {
    return this.membershipsService.joinCafe(user, dto);
  }

  @Get('me')
  @ApiOperation({ summary: 'List authenticated customer memberships across cafes' })
  listMyMemberships(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: PaginationQueryDto,
  ) {
    return this.membershipsService.listMyMemberships(user.id, query);
  }

  @Get('consents/me')
  @ApiOperation({ summary: 'Get authenticated customer privacy & analytics consents' })
  getMyConsents(@CurrentUser() user: AuthenticatedUser) {
    return this.membershipsService.getMyConsents(user.id);
  }

  @Put('consents/me')
  @ApiOperation({ summary: 'Update customer consent for analytics or marketing' })
  updateMyConsent(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateConsentDto,
  ) {
    return this.membershipsService.updateMyConsent(user.id, dto);
  }

  @Get('cafe/:cafeId')
  @UseGuards(TenantIsolationGuard, RolesGuard)
  @TenantRoles(TenantRole.OWNER, TenantRole.MANAGER, TenantRole.CASHIER)
  @ApiHeader({ name: 'X-Tenant-Id', required: true })
  @ApiOperation({ summary: 'List cafe members with pagination and filtering' })
  listCafeMembers(
    @TenantId() tenantId: string,
    @Param('cafeId', ParseUUIDPipe) cafeId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListCafeMembersQueryDto,
    @Req() req: any,
  ) {
    return this.membershipsService.listCafeMembers(
      tenantId,
      cafeId,
      user,
      req.tenantRole,
      req.staffBranchId,
      query,
    );
  }

  @Get(':membershipId')
  @ApiOperation({ summary: 'Get membership details (owner customer or authorized tenant staff)' })
  getMembershipDetails(
    @Param('membershipId', ParseUUIDPipe) membershipId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Headers('x-tenant-id') headerTenantId?: string,
  ) {
    return this.membershipsService.getMembershipDetails(
      membershipId,
      user,
      headerTenantId,
    );
  }

  @Patch(':membershipId/status')
  @UseGuards(TenantIsolationGuard, RolesGuard)
  @TenantRoles(TenantRole.OWNER, TenantRole.MANAGER)
  @ApiHeader({ name: 'X-Tenant-Id', required: true })
  @ApiOperation({ summary: 'Activate, suspend, or deactivate a membership' })
  updateStatus(
    @TenantId() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('membershipId', ParseUUIDPipe) membershipId: string,
    @Body() dto: UpdateMembershipStatusDto,
    @Req() req: any,
  ) {
    return this.membershipsService.updateStatus(
      tenantId,
      user,
      req.tenantRole,
      req.staffBranchId,
      membershipId,
      dto,
    );
  }
}
