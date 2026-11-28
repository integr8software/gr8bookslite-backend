import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { CompanyCurrencyModule } from '../../../common/currency/company-currency.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { FundMaintenanceController } from './fund-maintenance.controller';
import { FundMaintenanceService } from './fund-maintenance.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule, CompanyCurrencyModule],
  controllers: [FundMaintenanceController],
  providers: [FundMaintenanceService],
  exports: [FundMaintenanceService],
})
export class FundMaintenanceModule {}
