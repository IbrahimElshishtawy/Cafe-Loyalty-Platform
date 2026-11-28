import { Module } from '@nestjs/common';
import { LoyaltyController } from './loyalty.controller';
import { LoyaltyEngineService } from './loyalty-engine.service';
import { LoyaltyExpirationService } from './loyalty-expiration.service';
import { LoyaltyService } from './loyalty.service';

@Module({
  controllers: [LoyaltyController],
  providers: [LoyaltyEngineService, LoyaltyExpirationService, LoyaltyService],
  exports: [LoyaltyEngineService, LoyaltyExpirationService, LoyaltyService],
})
export class LoyaltyModule {}
