import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CafeStatus } from '@prisma/client';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  Min,
  Validate,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';

const DECIMAL_10_2_PATTERN = /^\d+(?:\.\d{1,2})?$/;
const MIN_AMOUNT_PER_POINT_MINOR = 100n; // 1.00
const MAX_AMOUNT_PER_POINT_MINOR = 9999999999n; // 99999999.99 (PostgreSQL Decimal(10, 2))

@ValidatorConstraint({ name: 'amountPerPointDecimal', async: false })
export class AmountPerPointDecimalConstraint
  implements ValidatorConstraintInterface
{
  validate(value: unknown): boolean {
    if (typeof value !== 'string') {
      return false;
    }

    const trimmed = value.trim();
    if (!DECIMAL_10_2_PATTERN.test(trimmed)) {
      return false;
    }

    const [wholePart, rawFrac = ''] = trimmed.split('.');
    const fracPart = rawFrac.padEnd(2, '0');
    try {
      const minor = BigInt(wholePart) * 100n + BigInt(fracPart);
      return (
        minor >= MIN_AMOUNT_PER_POINT_MINOR &&
        minor <= MAX_AMOUNT_PER_POINT_MINOR
      );
    } catch {
      return false;
    }
  }

  defaultMessage(): string {
    return 'amountPerPoint must be a decimal value between 1.00 and 99999999.99 with at most 2 decimal places';
  }
}

export class CreateCafeDto {
  @ApiProperty({ example: 'Roast & Brew Specialty Coffee' })
  @IsString()
  @IsNotEmpty()
  name: string;

  @ApiPropertyOptional({ example: 'Artisanal espresso bar & roastery' })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ example: 'https://cdn.example.com/logo.png' })
  @IsOptional()
  @IsUrl()
  logoUrl?: string;

  @ApiPropertyOptional({
    default: '10.00',
    description:
      'Amount spent per 1 point (decimal between 1.00 and 99999999.99, max 2 decimal places)',
  })
  @IsOptional()
  @Transform(({ value }) => {
    if (value === undefined || value === null) return value;
    if (typeof value === 'number') {
      return Number.isFinite(value) ? String(value) : value;
    }
    if (typeof value === 'string') {
      return value.trim();
    }
    return value;
  })
  @Validate(AmountPerPointDecimalConstraint)
  amountPerPoint?: string;

  @ApiPropertyOptional({ default: 50 })
  @IsOptional()
  @IsInt()
  @Min(1)
  minRedeemPoints?: number;

  @ApiPropertyOptional({ default: 'EGP' })
  @IsOptional()
  @IsString()
  currency?: string;
}

export class UpdateCafeDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUrl()
  logoUrl?: string;

  @ApiPropertyOptional({ enum: CafeStatus })
  @IsOptional()
  @IsEnum(CafeStatus)
  status?: CafeStatus;
}
