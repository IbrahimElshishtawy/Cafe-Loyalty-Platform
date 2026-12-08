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
import { CafesService } from './cafes.service';
import { CreateCafeDto, UpdateCafeDto } from './dto/cafe.dto';

@ApiTags('Cafes')
@ApiBearerAuth()
@ApiHeader({
  name: 'X-Tenant-Id',
  required: true,
  description: 'Tenant UUID for multi-tenant isolation',
})
@UseGuards(TenantIsolationGuard, RolesGuard)
@Controller('cafes')
export class CafesController {
  constructor(private readonly cafesService: CafesService) {}

  @Post()
  @TenantRoles(TenantRole.OWNER)
  @ApiOperation({ summary: 'Create a new cafe under the active tenant' })
  create(
    @TenantId() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateCafeDto,
  ) {
    return this.cafesService.create(tenantId, user.id, dto);
  }

  @Get()
  @TenantRoles(TenantRole.OWNER, TenantRole.MANAGER, TenantRole.CASHIER)
  @ApiOperation({ summary: 'List cafes belonging to the active tenant (scoped to authorized cafe)' })
  findAll(
    @TenantId() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: PaginationQueryDto,
    @Req() req: any,
  ) {
    return this.cafesService.findAll(
      tenantId,
      user,
      req.tenantRole,
      req.staffBranchId,
      query,
    );
  }

  @Get(':cafeId')
  @TenantRoles(TenantRole.OWNER, TenantRole.MANAGER, TenantRole.CASHIER)
  @ApiOperation({ summary: 'Get cafe details by ID (tenant & cafe-isolated)' })
  findOne(
    @TenantId() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('cafeId', ParseUUIDPipe) cafeId: string,
    @Req() req: any,
  ) {
    return this.cafesService.findOne(
      tenantId,
      user,
      req.tenantRole,
      req.staffBranchId,
      cafeId,
    );
  }

  @Patch(':cafeId')
  @TenantRoles(TenantRole.OWNER, TenantRole.MANAGER)
  @ApiOperation({
    summary:
      'Update cafe details (OWNER or tenant-wide MANAGER for metadata; OWNER/SUPER_ADMIN only for status)',
  })
  update(
    @TenantId() tenantId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('cafeId', ParseUUIDPipe) cafeId: string,
    @Body() dto: UpdateCafeDto,
    @Req() req: any,
  ) {
    return this.cafesService.update(
      tenantId,
      user,
      req.tenantRole,
      req.staffBranchId,
      cafeId,
      dto,
    );
  }
}
