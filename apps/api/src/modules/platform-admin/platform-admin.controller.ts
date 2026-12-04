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
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { PlatformRole } from '@prisma/client';
import type { Request } from 'express';
import {
  Permission,
  RequirePermissions,
} from '../../common/authorization/permissions';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { PlatformRoles } from '../../common/decorators/roles.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import {
  GetTenantDetailsQueryDto,
  ListPlatformAuditLogsQueryDto,
  ListPlatformBranchesQueryDto,
  ListPlatformCafesQueryDto,
  ListPlatformTenantsQueryDto,
  PlatformCreateTenantDto,
  PlatformUpdateCafeDto,
  PlatformUpdateTenantDto,
  UpdateBranchStatusDto,
  UpdateCafeStatusDto,
  UpdateTenantStatusDto,
} from './dto/platform-admin.dto';
import { PlatformAdminService } from './platform-admin.service';

@ApiTags('Platform Admin')
@ApiBearerAuth()
@UseGuards(RolesGuard, PermissionsGuard)
@PlatformRoles(PlatformRole.SUPER_ADMIN)
@Controller('platform-admin')
export class PlatformAdminController {
  constructor(private readonly platformAdminService: PlatformAdminService) {}

  // ==========================================================================
  // Tenants
  // ==========================================================================

  @Get('tenants')
  @RequirePermissions(Permission.PLATFORM_TENANTS_READ)
  @ApiOperation({ summary: 'List, search, and filter all tenants (Platform Admin)' })
  @ApiResponse({ status: 200, description: 'Paginated list of tenants' })
  @ApiResponse({ status: 403, description: 'Forbidden — requires SUPER_ADMIN' })
  listTenants(@Query() query: ListPlatformTenantsQueryDto) {
    return this.platformAdminService.listTenants(query);
  }

  @Post('tenants')
  @RequirePermissions(Permission.PLATFORM_TENANTS_MANAGE)
  @ApiOperation({ summary: 'Create a new tenant (Platform Admin)' })
  @ApiResponse({ status: 201, description: 'Tenant created' })
  @ApiResponse({ status: 409, description: 'Tenant slug already in use' })
  createTenant(
    @Body() dto: PlatformCreateTenantDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.platformAdminService.createTenant(dto, user, req.ip);
  }

  @Get('tenants/:tenantId')
  @RequirePermissions(Permission.PLATFORM_TENANTS_READ)
  @ApiOperation({ summary: 'Get detailed tenant view including owners, bounded cafes/branches pages, and stats' })
  @ApiResponse({ status: 200, description: 'Tenant details' })
  @ApiResponse({ status: 404, description: 'Tenant not found' })
  getTenantDetails(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Query() query: GetTenantDetailsQueryDto,
  ) {
    return this.platformAdminService.getTenantDetails(tenantId, query);
  }

  @Patch('tenants/:tenantId')
  @RequirePermissions(Permission.PLATFORM_TENANTS_MANAGE)
  @ApiOperation({ summary: 'Update tenant metadata or subscription plan' })
  @ApiResponse({ status: 200, description: 'Tenant updated' })
  updateTenant(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Body() dto: PlatformUpdateTenantDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.platformAdminService.updateTenant(tenantId, dto, user, req.ip);
  }

  @Patch('tenants/:tenantId/status')
  @RequirePermissions(Permission.PLATFORM_TENANTS_MANAGE)
  @ApiOperation({ summary: 'Activate, suspend, or change tenant status (non-destructive, audited)' })
  @ApiResponse({ status: 200, description: 'Tenant status updated' })
  updateTenantStatus(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Body() dto: UpdateTenantStatusDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.platformAdminService.updateTenantStatus(
      tenantId,
      dto,
      user,
      req.ip,
    );
  }

  @Get('tenants/:tenantId/activity')
  @RequirePermissions(Permission.PLATFORM_TENANTS_READ)
  @ApiOperation({ summary: 'View tenant-level audit activity' })
  @ApiResponse({ status: 200, description: 'Paginated tenant activity logs' })
  getTenantActivity(
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Query() query: PaginationQueryDto,
  ) {
    return this.platformAdminService.getTenantActivity(tenantId, query);
  }

  // ==========================================================================
  // Cafes
  // ==========================================================================

  @Get('cafes')
  @RequirePermissions(Permission.PLATFORM_CAFES_READ)
  @ApiOperation({ summary: 'List, search, and filter all cafes across tenants' })
  @ApiResponse({ status: 200, description: 'Paginated list of cafes' })
  listCafes(@Query() query: ListPlatformCafesQueryDto) {
    return this.platformAdminService.listCafes(query);
  }

  @Get('cafes/:cafeId')
  @RequirePermissions(Permission.PLATFORM_CAFES_READ)
  @ApiOperation({ summary: 'Get cafe details, branches, loyalty status, and operational stats' })
  @ApiResponse({ status: 200, description: 'Cafe details' })
  getCafeDetails(@Param('cafeId', ParseUUIDPipe) cafeId: string) {
    return this.platformAdminService.getCafeDetails(cafeId);
  }

  @Patch('cafes/:cafeId')
  @RequirePermissions(Permission.PLATFORM_CAFES_MANAGE)
  @ApiOperation({ summary: 'Update permitted cafe metadata (preserves tenant ownership)' })
  @ApiResponse({ status: 200, description: 'Cafe updated' })
  updateCafe(
    @Param('cafeId', ParseUUIDPipe) cafeId: string,
    @Body() dto: PlatformUpdateCafeDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.platformAdminService.updateCafe(cafeId, dto, user, req.ip);
  }

  @Patch('cafes/:cafeId/status')
  @RequirePermissions(Permission.PLATFORM_CAFES_MANAGE)
  @ApiOperation({ summary: 'Activate or suspend a cafe (audited)' })
  @ApiResponse({ status: 200, description: 'Cafe status updated' })
  updateCafeStatus(
    @Param('cafeId', ParseUUIDPipe) cafeId: string,
    @Body() dto: UpdateCafeStatusDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.platformAdminService.updateCafeStatus(
      cafeId,
      dto,
      user,
      req.ip,
    );
  }

  // ==========================================================================
  // Branches
  // ==========================================================================

  @Get('branches')
  @RequirePermissions(Permission.PLATFORM_BRANCHES_READ)
  @ApiOperation({ summary: 'List and filter branches across platform' })
  @ApiResponse({ status: 200, description: 'Paginated list of branches' })
  listBranches(@Query() query: ListPlatformBranchesQueryDto) {
    return this.platformAdminService.listBranches(query);
  }

  @Get('branches/:branchId')
  @RequirePermissions(Permission.PLATFORM_BRANCHES_READ)
  @ApiOperation({ summary: 'Get branch details, assigned staff, and operational statistics' })
  @ApiResponse({ status: 200, description: 'Branch details' })
  getBranchDetails(@Param('branchId', ParseUUIDPipe) branchId: string) {
    return this.platformAdminService.getBranchDetails(branchId);
  }

  @Patch('branches/:branchId/status')
  @RequirePermissions(Permission.PLATFORM_BRANCHES_MANAGE)
  @ApiOperation({ summary: 'Activate or deactivate a branch (never reassigns tenant or cafe)' })
  @ApiResponse({ status: 200, description: 'Branch status updated' })
  updateBranchStatus(
    @Param('branchId', ParseUUIDPipe) branchId: string,
    @Body() dto: UpdateBranchStatusDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    return this.platformAdminService.updateBranchStatus(
      branchId,
      dto,
      user,
      req.ip,
    );
  }

  // ==========================================================================
  // Audit Logs
  // ==========================================================================

  @Get('audit-logs')
  @RequirePermissions(Permission.PLATFORM_AUDIT_READ)
  @ApiOperation({ summary: 'List and filter platform-wide administrative audit logs' })
  @ApiResponse({ status: 200, description: 'Paginated audit logs' })
  listAuditLogs(@Query() query: ListPlatformAuditLogsQueryDto) {
    return this.platformAdminService.listAuditLogs(query);
  }
}
