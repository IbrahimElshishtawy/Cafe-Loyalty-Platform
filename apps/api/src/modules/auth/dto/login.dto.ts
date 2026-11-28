import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class LoginDto {
  @ApiProperty({
    description: 'User email address or phone number',
    example: 'owner@roastdemo.app',
  })
  @IsString()
  @MinLength(3)
  @MaxLength(150)
  identifier: string | undefined;

  @ApiProperty({ example: 'Owner123456!' })
  @IsString()
  @MinLength(8)
  @MaxLength(72)
  password: string | undefined;

  @ApiPropertyOptional({ example: 'Chrome macOS' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  deviceInfo?: string;
}
