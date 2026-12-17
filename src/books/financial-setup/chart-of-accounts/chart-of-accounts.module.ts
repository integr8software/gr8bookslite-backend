import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { CompanyCurrencyModule } from '../../../common/currency/company-currency.module';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { ChartOfAccountsController } from './chart-of-accounts.controller';
import { ChartOfAccountsService } from './chart-of-accounts.service';
import { ChartOfAccountsLookupService } from './lookups/chart-of-accounts-lookup.service';
import { ChartAccountBankSyncService } from './services/chart-account-bank-sync.service';
import { ChartAccountImportAnalysisService } from './chart-account-import-analysis.service';
import { ChartAccountReplacementService } from './chart-account-replacement.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule, CompanyCurrencyModule, ConfigModule],
  controllers: [ChartOfAccountsController],
  providers: [
    ChartOfAccountsService,
    ChartOfAccountsLookupService,
    ChartAccountBankSyncService,
    ChartAccountImportAnalysisService,
    ChartAccountReplacementService,
  ],
  exports: [ChartOfAccountsService, ChartOfAccountsLookupService],
})
export class ChartOfAccountsModule {}
