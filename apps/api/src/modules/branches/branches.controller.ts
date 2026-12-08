import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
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
import { BranchesService } from './branches.service';
import { CreateBranchDto, UpdateBranchDto } from './dto/branch.dto';

@ApiTags('Branches')
@ApiBearerAuth()
@ApiHeader({
  name: 'X-Tenant-Id',
  required: true,
  description: 'Tenant UUID for multi-tenant isolation',
})
@UseGuards(TenantIsolationGuard, RolesGuard)
@Controller()
export class BranchesController {
  constructor(private readonly branchesService: BranchesService) {}

  @Post('cafes/:cafeId/branches')
  @TenantRoles(TenantRole.OWNER, TenantRole.MANAGER)
  @ApiOperation({ summary: 'Create a new branch under a cafe (OWNER or tenant-wide MANAGER)' })
  create(
    @TenantId() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('cafeId', ParseUUIDPipe) cafeId: string,
    @Body() dto: CreateBranchDto,
    @Req() req: any,
  ) {
    return this.branchesService.create(
      tenantId,
      user,
      req.tenantRole,
      req.staffBranchId,
      cafeId,
      dto,
    );
  }

  @Get('cafes/:cafeId/branches')
  @TenantRoles(TenantRole.OWNER, TenantRole.MANAGER, TenantRole.CASHIER)
  @ApiOperation({ summary: 'List branches for a cafe (tenant & cafe-isolated)' })
  findAllByCafe(
    @TenantId() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('cafeId', ParseUUIDPipe) cafeId: string,
    @Query() query: PaginationQueryDto,
    @Req() req: any,
  ) {
    return this.branchesService.findAllByCafe(
      tenantId,
      user,
      req.tenantRole,
      req.staffBranchId,
      cafeId,
      query,
    );
  }

  @Patch('branches/:branchId')
  @TenantRoles(TenantRole.OWNER, TenantRole.MANAGER)
  @ApiOperation({
    summary:
      'Update branch settings and geofence coordinates (OWNER/SUPER_ADMIN only for status changes)',
  })
  update(
    @TenantId() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body() dto: UpdateBranchDto,
    @Req() req: any,
  ) {
    return this.branchesService.update(
      tenantId,
      user,
      req.tenantRole,
      req.staffBranchId,
      branchId,
      dto,
    );
  }
}
