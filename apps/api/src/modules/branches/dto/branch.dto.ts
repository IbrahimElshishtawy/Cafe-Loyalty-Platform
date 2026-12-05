import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BranchStatus } from '@prisma/client';
import {
  IsEnum,
  IsInt,
  IsLatitude,
  IsLongitude,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';

export class CreateBranchDto {
  @ApiProperty({ example: 'Maadi Branch' })
  @IsString()
  @IsNotEmpty()
  name: string;

  @ApiPropertyOptional({ example: 'Road 9, Maadi, Cairo' })
  @IsOptional()
  @IsString()
  address?: string;

  @ApiPropertyOptional({ example: 29.9602 })
  @IsOptional()
  @IsLatitude()
  latitude?: number;

  @ApiPropertyOptional({ example: 31.2569 })
  @IsOptional()
  @IsLongitude()
  longitude?: number;

  @ApiPropertyOptional({ default: 200, minimum: 50, maximum: 5000 })
  @IsOptional()
  @IsInt()
  @Min(50)
  @Max(5000)
  geofenceRadius?: number;

  @ApiPropertyOptional({ default: 50, minimum: 10, maximum: 500 })
  @IsOptional()
  @IsInt()
  @Min(10)
  @Max(500)
  checkinRadiusMeters?: number;

  @ApiPropertyOptional({ default: 50, minimum: 5, maximum: 500 })
  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(500)
  checkinMaxAccuracyMeters?: number;

  @ApiPropertyOptional({ default: 15, minimum: 5, maximum: 300 })
  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(300)
  checkinMaxLocationAgeSeconds?: number;

  @ApiPropertyOptional({ default: 120, minimum: 30, maximum: 600 })
  @IsOptional()
  @IsInt()
  @Min(30)
  @Max(600)
  checkinChallengeTtlSeconds?: number;
}

export class UpdateBranchDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  address?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsLatitude()
  latitude?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsLongitude()
  longitude?: number;

  @ApiPropertyOptional({ minimum: 50, maximum: 5000 })
  @IsOptional()
  @IsInt()
  @Min(50)
  @Max(5000)
  geofenceRadius?: number;

  @ApiPropertyOptional({ minimum: 10, maximum: 500 })
  @IsOptional()
  @IsInt()
  @Min(10)
  @Max(500)
  checkinRadiusMeters?: number;

  @ApiPropertyOptional({ minimum: 5, maximum: 500 })
  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(500)
  checkinMaxAccuracyMeters?: number;

  @ApiPropertyOptional({ minimum: 5, maximum: 300 })
  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(300)
  checkinMaxLocationAgeSeconds?: number;

  @ApiPropertyOptional({ minimum: 30, maximum: 600 })
  @IsOptional()
  @IsInt()
  @Min(30)
  @Max(600)
  checkinChallengeTtlSeconds?: number;

  @ApiPropertyOptional({ enum: BranchStatus })
  @IsOptional()
  @IsEnum(BranchStatus)
  status?: BranchStatus;
}
