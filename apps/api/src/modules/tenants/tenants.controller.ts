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
import {
  AddTenantMemberDto,
  CreateTenantDto,
  UpdateTenantMemberDto,
} from './dto/tenant.dto';
import { TenantsService } from './tenants.service';

@ApiTags('Tenants')
@ApiBearerAuth()
@Controller('tenants')
export class TenantsController {
  constructor(private readonly tenantsService: TenantsService) {}

  @Post()
  @ApiOperation({ summary: 'Create a new tenant (caller becomes OWNER)' })
  create(@Body() dto: CreateTenantDto, @CurrentUser() user: AuthenticatedUser) {
    return this.tenantsService.create(dto, user);
  }

  @Get()
  @ApiOperation({ summary: 'List tenants accessible by current user' })
  findAll(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: PaginationQueryDto,
  ) {
    return this.tenantsService.findAll(user, query);
  }

  @Get(':tenantId/members')
  @UseGuards(TenantIsolationGuard, RolesGuard)
  @TenantRoles(TenantRole.OWNER, TenantRole.MANAGER)
  @ApiHeader({ name: 'X-Tenant-Id', required: false })
  @ApiOperation({ summary: 'List staff members of a tenant' })
  listMembers(
    @TenantId() tenantId: string,
    @Query() query: PaginationQueryDto,
    @Req() req: any,
  ) {
    return this.tenantsService.listMembers(
      tenantId,
      query,
      req.tenantRole,
      req.staffBranchId,
    );
  }

  @Post(':tenantId/members')
  @UseGuards(TenantIsolationGuard, RolesGuard)
  @TenantRoles(TenantRole.OWNER, TenantRole.MANAGER)
  @ApiHeader({ name: 'X-Tenant-Id', required: false })
  @ApiOperation({ summary: 'Add a staff member to a tenant' })
  addMember(
    @TenantId() tenantId: string,
    @Body() dto: AddTenantMemberDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: any,
  ) {
    return this.tenantsService.addMember(
      tenantId,
      dto,
      user,
      req.tenantRole,
      req.staffBranchId,
    );
  }

  @Patch(':tenantId/members/:memberId')
  @UseGuards(TenantIsolationGuard, RolesGuard)
  @TenantRoles(TenantRole.OWNER)
  @ApiHeader({ name: 'X-Tenant-Id', required: false })
  @ApiOperation({ summary: 'Update a tenant staff member role or status' })
  updateMember(
    @TenantId() tenantId: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
    @Body() dto: UpdateTenantMemberDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.tenantsService.updateMember(tenantId, memberId, dto, user);
  }
}
