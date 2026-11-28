import { Module } from '@nestjs/common';
import { LoyaltyController } from './loyalty.controller';
import { LoyaltyEngineService } from './loyalty-engine.service';
import { LoyaltyService } from './loyalty.service';

@Module({
  controllers: [LoyaltyController],
  providers: [LoyaltyEngineService, LoyaltyService],
  exports: [LoyaltyEngineService, LoyaltyService],
})
export class LoyaltyModule {}
