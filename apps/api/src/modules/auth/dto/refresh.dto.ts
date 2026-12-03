import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString, MinLength } from 'class-validator';

export class RefreshTokenDto {
  @ApiPropertyOptional({
    description: 'Refresh token (optional when sent via HttpOnly cl_refresh cookie)',
  })
  @IsOptional()
  @IsString()
  @MinLength(20)
  refreshToken?: string;
}

export class LogoutDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  refreshToken?: string;

  @ApiPropertyOptional({
    default: false,
    description: 'Revoke all active sessions for the current user',
  })
  @IsOptional()
  @IsBoolean()
  allDevices?: boolean;
}
