import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { CompanyCurrencyModule } from '../../../common/currency/company-currency.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { FundsController } from './funds.controller';
import { FundsService } from './funds.service';
import { FundBalanceService } from './services/fund-balance.service';
import { FundLifecycleSyncService } from './services/fund-lifecycle-sync.service';
import { FundLimitService } from './services/fund-limit.service';
import { FundOpeningService } from './services/fund-opening.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule, CompanyCurrencyModule],
  controllers: [FundsController],
  providers: [FundsService, FundBalanceService, FundLifecycleSyncService, FundOpeningService, FundLimitService],
  exports: [FundsService, FundBalanceService, FundLifecycleSyncService, FundOpeningService, FundLimitService],
})
export class FundsModule {}
