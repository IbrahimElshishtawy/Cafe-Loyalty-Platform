import { Controller, Get, Param, ParseUUIDPipe, Query, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiHeader,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { TenantRole } from '@prisma/client';
import {
  Permission,
  RequirePermissions,
} from '../../common/authorization/permissions';
import { TenantRoles } from '../../common/decorators/roles.decorator';
import { TenantId } from '../../common/decorators/tenant-id.decorator';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { TenantIsolationGuard } from '../../common/guards/tenant-isolation.guard';
import { DashboardService } from './dashboard.service';
import {
  OwnerActivityQueryDto,
  OwnerAnalyticsQueryDto,
  OwnerBranchDetailQueryDto,
  OwnerBranchesQueryDto,
  OwnerOverviewQueryDto,
} from './dto/dashboard.dto';

@ApiTags('Cafe Owner Dashboard')
@ApiBearerAuth()
@ApiHeader({
  name: 'X-Tenant-Id',
  required: true,
  description: 'Authorized tenant UUID',
})
@UseGuards(TenantIsolationGuard, RolesGuard, PermissionsGuard)
@TenantRoles(TenantRole.OWNER)
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get('overview')
  @RequirePermissions(Permission.OWNER_DASHBOARD_READ)
  @ApiOperation({ summary: 'Cafe owner overview KPIs and recent activity' })
  @ApiResponse({ status: 200, description: 'Tenant-scoped overview metrics' })
  @ApiResponse({ status: 403, description: 'Forbidden — requires tenant OWNER' })
  getOverview(
    @TenantId() tenantId: string,
    @Query() query: OwnerOverviewQueryDto,
  ) {
    return this.dashboardService.getOwnerOverview(tenantId, query);
  }

  @Get('analytics')
  @RequirePermissions(Permission.OWNER_ANALYTICS_READ)
  @ApiOperation({ summary: 'Cafe owner time-series analytics and performance comparisons' })
  @ApiResponse({ status: 200, description: 'Database-aggregated analytics' })
  getAnalytics(
    @TenantId() tenantId: string,
    @Query() query: OwnerAnalyticsQueryDto,
  ) {
    return this.dashboardService.getOwnerAnalytics(tenantId, query);
  }

  @Get('branches')
  @RequirePermissions(Permission.OWNER_BRANCHES_READ)
  @ApiOperation({ summary: 'List authorized branches with performance and staff metrics' })
  @ApiResponse({ status: 200, description: 'Paginated branch dashboard comparison' })
  getBranches(
    @TenantId() tenantId: string,
    @Query() query: OwnerBranchesQueryDto,
  ) {
    return this.dashboardService.getOwnerBranches(tenantId, query);
  }

  @Get('branches/:branchId')
  @RequirePermissions(Permission.OWNER_BRANCHES_READ)
  @ApiOperation({ summary: 'Detailed branch dashboard for a single authorized branch' })
  @ApiResponse({ status: 200, description: 'Branch dashboard detail' })
  @ApiResponse({ status: 404, description: 'Branch not found in tenant' })
  getBranchDetail(
    @TenantId() tenantId: string,
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Query() query: OwnerBranchDetailQueryDto,
  ) {
    return this.dashboardService.getOwnerBranchDetail(tenantId, branchId, query);
  }

  @Get('activity')
  @RequirePermissions(Permission.OWNER_ACTIVITY_READ)
  @ApiOperation({ summary: 'Paginated tenant-scoped activity and audit events' })
  @ApiResponse({ status: 200, description: 'Paginated tenant activity' })
  getActivity(
    @TenantId() tenantId: string,
    @Query() query: OwnerActivityQueryDto,
  ) {
    return this.dashboardService.getOwnerActivity(tenantId, query);
  }
}
