import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';
import { AnalyticsPeriod } from '../../../common/utilities/date-range.util';

export class OwnerOverviewQueryDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Optional cafe filter within the authorized tenant' })
  @IsOptional()
  @IsUUID()
  cafeId?: string;
}

export class DateRangeFilterDto {
  @ApiPropertyOptional({ enum: ['daily', 'weekly', 'monthly', 'custom'], default: 'daily' })
  @IsOptional()
  @IsIn(['daily', 'weekly', 'monthly', 'custom'])
  period?: AnalyticsPeriod;

  @ApiPropertyOptional({ description: 'Start date (YYYY-MM-DD or ISO 8601)' })
  @IsOptional()
  @IsDateString()
  from?: string;

  @ApiPropertyOptional({ description: 'End date (YYYY-MM-DD or ISO 8601)' })
  @IsOptional()
  @IsDateString()
  to?: string;

  @ApiPropertyOptional({ description: 'IANA timezone (e.g. UTC, Africa/Cairo)', default: 'UTC' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  timezone?: string;
}

export class OwnerAnalyticsQueryDto extends DateRangeFilterDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  cafeId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  branchId?: string;
}

export class OwnerBranchesQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  cafeId?: string;

  @ApiPropertyOptional({ enum: ['daily', 'weekly', 'monthly', 'custom'] })
  @IsOptional()
  @IsIn(['daily', 'weekly', 'monthly', 'custom'])
  period?: AnalyticsPeriod;

  @ApiPropertyOptional({ description: 'Start date (YYYY-MM-DD or ISO 8601)' })
  @IsOptional()
  @IsDateString()
  from?: string;

  @ApiPropertyOptional({ description: 'End date (YYYY-MM-DD or ISO 8601)' })
  @IsOptional()
  @IsDateString()
  to?: string;

  @ApiPropertyOptional({ description: 'IANA timezone (default UTC)' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  timezone?: string;
}

export class OwnerBranchDetailQueryDto extends DateRangeFilterDto {
  @ApiPropertyOptional({ default: 10, minimum: 1, maximum: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  recentLimit = 10;
}

export class OwnerActivityQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ example: 'CAFE_UPDATED' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  action?: string;

  @ApiPropertyOptional({ description: 'ISO 8601 start date or YYYY-MM-DD' })
  @IsOptional()
  @IsDateString()
  from?: string;

  @ApiPropertyOptional({ description: 'ISO 8601 end date or YYYY-MM-DD (inclusive full day for date-only)' })
  @IsOptional()
  @IsDateString()
  to?: string;

  @ApiPropertyOptional({ description: 'IANA timezone for date-only bounds (default UTC)' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  timezone?: string;
}

export class ManagerDashboardQueryDto extends DateRangeFilterDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Branch UUID (optional for tenant-wide manager/owner; must match assigned branch for branch managers)',
  })
  @IsOptional()
  @IsUUID()
  branchId?: string;
}

export class ManagerAnalyticsQueryDto extends DateRangeFilterDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  branchId?: string;
}

export class ManagerActivityQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ description: 'ISO 8601 start date or YYYY-MM-DD' })
  @IsOptional()
  @IsDateString()
  from?: string;

  @ApiPropertyOptional({ description: 'ISO 8601 end date or YYYY-MM-DD (inclusive full day for date-only)' })
  @IsOptional()
  @IsDateString()
  to?: string;

  @ApiPropertyOptional({ description: 'IANA timezone for date-only bounds (default UTC)' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  timezone?: string;
}
