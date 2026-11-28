import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { LoyaltyProgramStatus, LoyaltyProgramType } from '@prisma/client';
import {
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';

export class CreateLoyaltyProgramDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  cafeId: string;

  @ApiProperty({ example: 'Roast Points Club' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name: string;

  @ApiProperty({ enum: LoyaltyProgramType })
  @IsEnum(LoyaltyProgramType)
  type: LoyaltyProgramType;

  @ApiProperty({
    description: 'Type-specific validated JSON configuration',
    example: {
      amountPerPoint: '10.00',
      pointsPerUnit: 1,
      minPurchaseAmount: '20.00',
      roundingPolicy: 'FLOOR',
      currency: 'EGP',
    },
  })
  @IsObject()
  configuration: Record<string, unknown>;

  @ApiPropertyOptional({
    enum: LoyaltyProgramStatus,
    default: LoyaltyProgramStatus.ACTIVE,
  })
  @IsOptional()
  @IsEnum(LoyaltyProgramStatus)
  status?: LoyaltyProgramStatus;
}

export class UpdateLoyaltyProgramDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({ enum: LoyaltyProgramType })
  @IsOptional()
  @IsEnum(LoyaltyProgramType)
  type?: LoyaltyProgramType;

  @ApiPropertyOptional({
    description:
      'Required to be true when changing program type; confirms historical balances/progress will be preserved untouched',
  })
  @IsOptional()
  @IsBoolean()
  confirmTypeChange?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  configuration?: Record<string, unknown>;
}

export class UpdateLoyaltyProgramStatusDto {
  @ApiProperty({ enum: LoyaltyProgramStatus })
  @IsEnum(LoyaltyProgramStatus)
  status: LoyaltyProgramStatus;
}
