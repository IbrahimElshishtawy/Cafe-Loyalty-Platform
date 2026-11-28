import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ConsentType, MembershipStatus } from '@prisma/client';
import {
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';

export class JoinCafeDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Target Cafe UUID to join',
  })
  @IsOptional()
  @IsUUID()
  cafeId?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Optional Branch UUID where the customer joined',
  })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({
    description: 'Optional opaque Branch static QR code to join via scan',
  })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  branchQrCode?: string;
}

export class ListCafeMembersQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: MembershipStatus })
  @IsOptional()
  @IsEnum(MembershipStatus)
  status?: MembershipStatus;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({
    description: 'Search by customer name, phone, email, or membership number',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}

export class UpdateMembershipStatusDto {
  @ApiProperty({ enum: MembershipStatus })
  @IsEnum(MembershipStatus)
  status: MembershipStatus;
}

export class UpdateConsentDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  tenantId: string;

  @ApiProperty({ enum: ConsentType })
  @IsEnum(ConsentType)
  consentType: ConsentType;

  @ApiProperty()
  @IsBoolean()
  isGranted: boolean;
}
