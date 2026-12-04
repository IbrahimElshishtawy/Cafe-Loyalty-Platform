import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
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
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { TenantRoles } from '../../common/decorators/roles.decorator';
import { TenantId } from '../../common/decorators/tenant-id.decorator';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { TenantIsolationGuard } from '../../common/guards/tenant-isolation.guard';
import { DashboardService } from './dashboard.service';
import {
  ManagerActivityQueryDto,
  ManagerAnalyticsQueryDto,
  ManagerDashboardQueryDto,
} from './dto/dashboard.dto';

@ApiTags('Cafe Manager Dashboard')
@ApiBearerAuth()
@ApiHeader({
  name: 'X-Tenant-Id',
  required: true,
  description: 'Authorized tenant UUID',
})
@UseGuards(TenantIsolationGuard, RolesGuard, PermissionsGuard)
@TenantRoles(TenantRole.OWNER, TenantRole.MANAGER)
@Controller('manager')
export class ManagerDashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get('dashboard')
  @RequirePermissions(Permission.MANAGER_DASHBOARD_READ)
  @ApiOperation({ summary: 'Manager branch dashboard overview and operational stats' })
  @ApiResponse({ status: 200, description: 'Branch-scoped manager dashboard' })
  @ApiResponse({ status: 403, description: 'Forbidden — cashier or unassigned branch' })
  getDashboard(
    @TenantId() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ManagerDashboardQueryDto,
    @Req() req: any,
  ) {
    return this.dashboardService.getManagerDashboard(
      user,
      tenantId,
      req.tenantRole,
      req.staffBranchId,
      query,
    );
  }

  @Get('analytics')
  @RequirePermissions(Permission.MANAGER_ANALYTICS_READ)
  @ApiOperation({ summary: 'Manager branch analytics and cashier/reward performance' })
  @ApiResponse({ status: 200, description: 'Branch-scoped analytics' })
  getAnalytics(
    @TenantId() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ManagerAnalyticsQueryDto,
    @Req() req: any,
  ) {
    return this.dashboardService.getManagerAnalytics(
      user,
      tenantId,
      req.tenantRole,
      req.staffBranchId,
      query,
    );
  }

  @Get('activity')
  @RequirePermissions(Permission.MANAGER_ACTIVITY_READ)
  @ApiOperation({ summary: 'Paginated manager branch activity feed' })
  @ApiResponse({ status: 200, description: 'Paginated branch activity' })
  getActivity(
    @TenantId() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ManagerActivityQueryDto,
    @Req() req: any,
  ) {
    return this.dashboardService.getManagerActivity(
      user,
      tenantId,
      req.tenantRole,
      req.staffBranchId,
      query,
    );
  }
}
