import { Module } from '@nestjs/common';
import { FundMaintenanceModule } from '../../maintenance/fund-maintenance/fund-maintenance.module';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { CompanyCurrencyModule } from '../../../common/currency/company-currency.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { TablePreferencesModule } from '../../../core/table-preferences/table-preferences.module';
import { RevolvingFundController } from './revolving-fund.controller';
import { RevolvingFundService } from './revolving-fund.service';
import { RealtimeModule } from '../../../core/realtime/realtime.module';

@Module({
  imports: [RealtimeModule, FundMaintenanceModule, PrismaModule, AccessControlModule, AuthModule, CompanyCurrencyModule, TablePreferencesModule],
  controllers: [RevolvingFundController],
  providers: [RevolvingFundService],
  exports: [RevolvingFundService],
})
export class RevolvingFundModule {}
