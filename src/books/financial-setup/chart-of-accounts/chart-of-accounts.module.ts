import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { CompanyCurrencyModule } from '../../../common/currency/company-currency.module';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { RealtimeModule } from '../../../core/realtime/realtime.module';
import { ChartOfAccountsController } from './chart-of-accounts.controller';
import { ChartOfAccountsService } from './chart-of-accounts.service';
import { ChartOfAccountsLookupService } from './lookups/chart-of-accounts-lookup.service';
import { ChartAccountBankSyncService } from './services/chart-account-bank-sync.service';
import { ChartAccountImportAnalysisService } from './chart-account-import-analysis.service';
import { ChartAccountReplacementService } from './chart-account-replacement.service';
import { ModuleSettingsModule } from '../../system-administration/module-settings/module-settings.module';
import { ChartOfAccountsSettingsController } from './settings/chart-of-accounts-settings.controller';
import { ChartOfAccountsSettingsService } from './settings/chart-of-accounts-settings.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule, CompanyCurrencyModule, ConfigModule, ModuleSettingsModule, RealtimeModule],
  controllers: [ChartOfAccountsController, ChartOfAccountsSettingsController],
  providers: [
    ChartOfAccountsService,
    ChartOfAccountsLookupService,
    ChartAccountBankSyncService,
    ChartAccountImportAnalysisService,
    ChartAccountReplacementService,
    ChartOfAccountsSettingsService,
  ],
  exports: [ChartOfAccountsService, ChartOfAccountsLookupService, ChartOfAccountsSettingsService],
})
export class ChartOfAccountsModule {}
