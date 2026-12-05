import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AllExceptionsFilter } from './common/filters/http-exception.filter';
import { CsrfGuard } from './common/guards/csrf.guard';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { PostgresThrottlerStorage } from './common/services/postgres-throttler.storage';
import { DatabaseModule } from './database/database.module';
import { PrismaService } from './database/prisma.service';
import { AuditModule } from './modules/audit/audit.module';
import { AuthModule } from './modules/auth/auth.module';
import { BranchesModule } from './modules/branches/branches.module';
import { CafesModule } from './modules/cafes/cafes.module';
import { CheckinModule } from './modules/checkin/checkin.module';
import { CustomerAuthModule } from './modules/customer-auth/customer-auth.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';
import { HealthModule } from './modules/health/health.module';
import { LoyaltyModule } from './modules/loyalty/loyalty.module';
import { MembershipsModule } from './modules/memberships/memberships.module';
import { PlatformAdminModule } from './modules/platform-admin/platform-admin.module';
import { PurchasesModule } from './modules/purchases/purchases.module';
import { QrModule } from './modules/qr/qr.module';
import { RewardsModule } from './modules/rewards/rewards.module';
import { TenantsModule } from './modules/tenants/tenants.module';
import { VisitsModule } from './modules/visits/visits.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env', '.env.local'],
    }),
    DatabaseModule,
    ThrottlerModule.forRootAsync({
      imports: [DatabaseModule],
      inject: [ConfigService, PrismaService],
      useFactory: (config: ConfigService, prisma: PrismaService) => {
        const storageMode = (
          config.get<string>('THROTTLE_STORAGE') || 'postgres'
        ).toLowerCase();
        return {
          throttlers: [
            {
              ttl: Number(config.get('THROTTLE_TTL_MS', 60000)),
              limit: Number(config.get('THROTTLE_LIMIT', 100)),
            },
          ],
          ...(storageMode === 'memory'
            ? {}
            : { storage: new PostgresThrottlerStorage(prisma) }),
        };
      },
    }),
    AuditModule,
    HealthModule,
    AuthModule,
    CustomerAuthModule,
    TenantsModule,
    CafesModule,
    BranchesModule,
    MembershipsModule,
    QrModule,
    VisitsModule,
    CheckinModule,
    LoyaltyModule,
    RewardsModule,
    PurchasesModule,
    PlatformAdminModule,
    DashboardModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: CsrfGuard,
    },
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_FILTER,
      useClass: AllExceptionsFilter,
    },
  ],
})
export class AppModule {}
