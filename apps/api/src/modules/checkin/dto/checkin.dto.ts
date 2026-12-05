import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsDateString,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class CreateVisitChallengeDto {
  @ApiProperty({ example: 'cf_a1b2c3d4e5f6' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  cafeCode: string;

  @ApiProperty({ example: 'br_f6e5d4c3b2a1' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  branchCode: string;
}

export class GpsCheckinDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  challengeId: string;

  @ApiProperty({ example: 29.9602 })
  @IsNumber()
  latitude: number;

  @ApiProperty({ example: 31.2569 })
  @IsNumber()
  longitude: number;

  @ApiProperty({ example: 15, description: 'Reported GPS accuracy in meters' })
  @IsNumber()
  @Min(0)
  accuracyMeters: number;

  @ApiProperty({
    example: '2026-12-05T12:00:00.000Z',
    description: 'ISO 8601 timestamp when the browser captured the location',
  })
  @IsDateString()
  capturedAt: string;

  @ApiProperty({ minLength: 8, maxLength: 128 })
  @IsString()
  @IsNotEmpty()
  @MinLength(8)
  @MaxLength(128)
  idempotencyKey: string;

  @ApiPropertyOptional({
    description:
      'Optional display name if completing first check-in from a pre-registration session',
    maxLength: 80,
  })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  displayName?: string;
}

export class RequestFallbackQrDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  challengeId: string;

  @ApiPropertyOptional({ maxLength: 80 })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  displayName?: string;
}

export class IssueVisitPassDto {
  @ApiProperty({
    example: 'fb_xxxxxxxxxxxxxxxx',
    description: 'Temporary customer fallback QR code scanned by the cashier',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  fallbackCode: string;
}

export class RedeemVisitPassDto {
  @ApiPropertyOptional({
    description: 'Single-use Visit Pass token issued by cashier',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  passToken?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Active challenge ID when redeeming a session-bound pass via polling',
  })
  @IsOptional()
  @IsUUID()
  challengeId?: string;

  @ApiProperty({ minLength: 8, maxLength: 128 })
  @IsString()
  @IsNotEmpty()
  @MinLength(8)
  @MaxLength(128)
  idempotencyKey: string;

  @ApiPropertyOptional({ maxLength: 80 })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  displayName?: string;
}
