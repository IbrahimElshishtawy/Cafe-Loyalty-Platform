import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { TenantMemberStatus, TenantRole } from '@prisma/client';
import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
} from 'class-validator';

export class CreateTenantDto {
  @ApiProperty({ example: 'Roast & Brew' })
  @IsString()
  @IsNotEmpty()
  name: string;

  @ApiProperty({ example: 'roast-and-brew' })
  @IsString()
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, {
    message: 'slug must be lowercase alphanumeric with hyphens only',
  })
  slug: string;

  @ApiPropertyOptional({ example: 'starter' })
  @IsOptional()
  @IsString()
  planCode?: string;
}

export class AddTenantMemberDto {
  @ApiProperty({
    description: 'Existing user email or phone',
    example: 'cashier@roastdemo.app',
  })
  @IsString()
  @IsNotEmpty()
  identifier: string;

  @ApiProperty({ enum: TenantRole, example: TenantRole.CASHIER })
  @IsEnum(TenantRole)
  role: TenantRole;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  branchId?: string;
}

export class UpdateTenantMemberDto {
  @ApiPropertyOptional({ enum: TenantRole })
  @IsOptional()
  @IsEnum(TenantRole)
  role?: TenantRole;

  @ApiPropertyOptional({ enum: TenantMemberStatus })
  @IsOptional()
  @IsEnum(TenantMemberStatus)
  status?: TenantMemberStatus;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  branchId?: string;
}
