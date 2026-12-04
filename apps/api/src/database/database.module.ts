import { Global, Module } from '@nestjs/common';
import { AuthorizationPolicyService } from '../common/services/authorization-policy.service';
import { StaffAuthorizationService } from '../common/services/staff-authorization.service';
import { PrismaService } from './prisma.service';

@Global()
@Module({
  providers: [PrismaService, StaffAuthorizationService, AuthorizationPolicyService],
  exports: [PrismaService, StaffAuthorizationService, AuthorizationPolicyService],
})
export class DatabaseModule {}
