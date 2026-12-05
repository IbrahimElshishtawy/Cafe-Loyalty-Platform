import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CreatePreSessionDto {
  @ApiPropertyOptional({
    description: 'Optional display name cached on pre-registration session',
    maxLength: 80,
  })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  displayName?: string;

  @ApiPropertyOptional({
    description: 'Idempotency key to prevent duplicate session creation on retries',
    maxLength: 128,
  })
  @IsOptional()
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  idempotencyKey?: string;
}

export class RegisterAnonymousCustomerDto {
  @ApiProperty({
    example: 'Ahmed',
    description: 'Display name only — no email, phone, OTP, or password required',
    minLength: 1,
    maxLength: 80,
  })
  @IsString()
  @IsNotEmpty()
  @MinLength(1)
  @MaxLength(80)
  displayName: string;

  @ApiPropertyOptional({
    description: 'Idempotency key to prevent duplicate account creation during retries',
    maxLength: 128,
  })
  @IsOptional()
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  idempotencyKey?: string;
}

export class CustomerLogoutDto {
  @ApiPropertyOptional({
    default: false,
    description: 'Revoke all active anonymous sessions for this customer',
  })
  @IsOptional()
  @IsBoolean()
  allDevices?: boolean;
}
