import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BranchStatus, CafeStatus, TenantStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';

export const TENANT_DETAILS_DEFAULT_LIMIT = 20;
export const TENANT_DETAILS_MAX_LIMIT = 50;

export class GetTenantDetailsQueryDto {
  @ApiPropertyOptional({ default: 1, minimum: 1, description: 'Page number for nested cafes list' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  cafesPage = 1;

  @ApiPropertyOptional({
    default: TENANT_DETAILS_DEFAULT_LIMIT,
    minimum: 1,
    maximum: TENANT_DETAILS_MAX_LIMIT,
    description: 'Page size for nested cafes list (max 50)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(TENANT_DETAILS_MAX_LIMIT)
  cafesLimit = TENANT_DETAILS_DEFAULT_LIMIT;

  @ApiPropertyOptional({ default: 1, minimum: 1, description: 'Page number for nested branches list' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  branchesPage = 1;

  @ApiPropertyOptional({
    default: TENANT_DETAILS_DEFAULT_LIMIT,
    minimum: 1,
    maximum: TENANT_DETAILS_MAX_LIMIT,
    description: 'Page size for nested branches list (max 50)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(TENANT_DETAILS_MAX_LIMIT)
  branchesLimit = TENANT_DETAILS_DEFAULT_LIMIT;
}

export class ListPlatformTenantsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Search by tenant name, slug, or owner name/email' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({ enum: TenantStatus })
  @IsOptional()
  @IsEnum(TenantStatus)
  status?: TenantStatus;

  @ApiPropertyOptional({ description: 'Filter by subscription plan code (starter | growth | pro)' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  planCode?: string;
}

export class PlatformCreateTenantDto {
  @ApiProperty({ example: 'Roast House Coffee' })
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @ApiProperty({ example: 'roast-house-coffee' })
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  @Matches(/^[a-z0-9-]+$/, {
    message: 'Slug must contain only lowercase letters, numbers, and hyphens',
  })
  slug!: string;

  @ApiPropertyOptional({ example: 'starter' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  planCode?: string;

  @ApiPropertyOptional({
    description: 'Optional email or phone of an existing active user to assign as tenant OWNER',
    example: 'owner@roasthouse.app',
  })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  ownerIdentifier?: string;
}

export class PlatformUpdateTenantDto {
  @ApiPropertyOptional({ example: 'Roast House Specialty Coffee' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({ example: 'roast-house-specialty' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  @Matches(/^[a-z0-9-]+$/, {
    message: 'Slug must contain only lowercase letters, numbers, and hyphens',
  })
  slug?: string;

  @ApiPropertyOptional({ example: 'growth' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  planCode?: string;
}

export class UpdateTenantStatusDto {
  @ApiProperty({ enum: TenantStatus })
  @IsEnum(TenantStatus)
  status!: TenantStatus;

  @ApiPropertyOptional({ example: 'Billing past due' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}

export class ListPlatformCafesQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Search by cafe name, tenant name/slug, or owner name/email' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  tenantId?: string;

  @ApiPropertyOptional({ enum: CafeStatus })
  @IsOptional()
  @IsEnum(CafeStatus)
  status?: CafeStatus;
}

export class PlatformUpdateCafeDto {
  @ApiPropertyOptional({ example: 'Roast House Downtown' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({ example: 'Artisan espresso bar' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiPropertyOptional({ example: 'https://cdn.example.com/logo.png' })
  @IsOptional()
  @IsUrl({ require_protocol: true })
  @MaxLength(500)
  logoUrl?: string;
}

export class UpdateCafeStatusDto {
  @ApiProperty({ enum: CafeStatus })
  @IsEnum(CafeStatus)
  status!: CafeStatus;

  @ApiPropertyOptional({ example: 'Compliance review' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}

export class ListPlatformBranchesQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Search by branch name or address' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  tenantId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  cafeId?: string;

  @ApiPropertyOptional({ enum: BranchStatus })
  @IsOptional()
  @IsEnum(BranchStatus)
  status?: BranchStatus;
}

export class UpdateBranchStatusDto {
  @ApiProperty({ enum: BranchStatus })
  @IsEnum(BranchStatus)
  status!: BranchStatus;

  @ApiPropertyOptional({ example: 'Temporarily closed for renovation' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}

export class ListPlatformAuditLogsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  tenantId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  actorId?: string;

  @ApiPropertyOptional({ example: 'PLATFORM_TENANT_SUSPENDED' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  action?: string;

  @ApiPropertyOptional({ example: 'Tenant' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  entityType?: string;

  @ApiPropertyOptional({ enum: ['SUCCESS', 'FAILURE'] })
  @IsOptional()
  @IsIn(['SUCCESS', 'FAILURE'])
  status?: 'SUCCESS' | 'FAILURE';

  @ApiPropertyOptional({ description: 'ISO 8601 start timestamp or YYYY-MM-DD' })
  @IsOptional()
  @IsDateString()
  from?: string;

  @ApiPropertyOptional({ description: 'ISO 8601 end timestamp or YYYY-MM-DD (inclusive full day for date-only)' })
  @IsOptional()
  @IsDateString()
  to?: string;

  @ApiPropertyOptional({ description: 'IANA timezone for date-only bounds (default UTC)' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  timezone?: string;
}
