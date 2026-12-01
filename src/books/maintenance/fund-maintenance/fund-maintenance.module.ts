import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { CompanyCurrencyModule } from '../../../common/currency/company-currency.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { FundMaintenanceController } from './fund-maintenance.controller';
import { FundMaintenanceService } from './fund-maintenance.service';
import { FundBalanceService } from './services/fund-balance.service';
import { FundLifecycleSyncService } from './services/fund-lifecycle-sync.service';
import { FundOpeningService } from './services/fund-opening.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule, CompanyCurrencyModule],
  controllers: [FundMaintenanceController],
  providers: [FundMaintenanceService, FundBalanceService, FundLifecycleSyncService, FundOpeningService],
  exports: [FundMaintenanceService, FundBalanceService, FundLifecycleSyncService, FundOpeningService],
})
export class FundMaintenanceModule {}
