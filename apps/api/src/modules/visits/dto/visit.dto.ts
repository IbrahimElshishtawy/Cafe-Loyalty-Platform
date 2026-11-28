import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { VisitStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';

export class StartVisitDto {
  @ApiProperty({
    description: 'Opaque static Branch QR code scanned by the customer',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  branchQrCode: string;
}

export class ConfirmVisitDto {
  @ApiProperty({
    description: 'Opaque static Customer QR code scanned by the cashier',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  customerQrCode: string;

  @ApiProperty({
    format: 'uuid',
    description: 'Branch UUID where the cashier is confirming the visit',
  })
  @IsUUID()
  branchId: string;
}

export class CancelVisitDto {
  @ApiPropertyOptional({ maxLength: 250 })
  @IsOptional()
  @IsString()
  @MaxLength(250)
  reason?: string;
}

export class ListVisitsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: VisitStatus })
  @IsOptional()
  @IsEnum(VisitStatus)
  status?: VisitStatus;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ description: 'ISO date string lower bound' })
  @IsOptional()
  @IsDateString()
  from?: string;

  @ApiPropertyOptional({ description: 'ISO date string upper bound' })
  @IsOptional()
  @IsDateString()
  to?: string;
}

export class CafeVisitStatsQueryDto {
  @ApiPropertyOptional({
    default: 30,
    minimum: 1,
    maximum: 365,
    description: 'Days without a confirmed visit to classify a customer as inactive',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(365)
  inactiveDays = 30;
}
