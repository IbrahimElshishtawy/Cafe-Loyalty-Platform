import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, IsUUID, MaxLength } from 'class-validator';

export class ResolveCustomerQrDto {
  @ApiProperty({ description: 'Opaque static customer QR payload' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  qrCode: string;

  @ApiProperty({
    format: 'uuid',
    description: 'Branch UUID where the cashier is scanning the customer QR',
  })
  @IsUUID()
  branchId: string;
}
