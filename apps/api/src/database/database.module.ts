import { Global, Module } from '@nestjs/common';
import { StaffAuthorizationService } from '../common/services/staff-authorization.service';
import { PrismaService } from './prisma.service';

@Global()
@Module({
  providers: [PrismaService, StaffAuthorizationService],
  exports: [PrismaService, StaffAuthorizationService],
})
export class DatabaseModule {}
