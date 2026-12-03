import { Module } from '@nestjs/common';
import { FundMaintenanceModule } from '../../maintenance/fund-maintenance/fund-maintenance.module';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { CompanyCurrencyModule } from '../../../common/currency/company-currency.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { TablePreferencesModule } from '../../../core/table-preferences/table-preferences.module';
import { PcfRfCountSheetController } from './pcf-rf-count-sheet.controller';
import { PcfRfCountSheetService } from './pcf-rf-count-sheet.service';
import { PcfRfCountSheetSourcesService } from './services/pcf-rf-count-sheet-sources.service';
import { RealtimeModule } from '../../../core/realtime/realtime.module';

@Module({
  imports: [RealtimeModule, FundMaintenanceModule, PrismaModule, AccessControlModule, AuthModule, CompanyCurrencyModule, TablePreferencesModule],
  controllers: [PcfRfCountSheetController],
  providers: [PcfRfCountSheetService, PcfRfCountSheetSourcesService],
  exports: [PcfRfCountSheetService],
})
export class PcfRfCountSheetModule {}
