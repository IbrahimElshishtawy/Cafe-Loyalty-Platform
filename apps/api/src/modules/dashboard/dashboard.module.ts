import { Module } from '@nestjs/common';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';
import { ManagerDashboardController } from './manager-dashboard.controller';

@Module({
  controllers: [DashboardController, ManagerDashboardController],
  providers: [DashboardService],
  exports: [DashboardService],
})
export class DashboardModule {}
