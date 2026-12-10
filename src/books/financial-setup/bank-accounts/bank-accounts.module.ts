import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { CompanyCurrencyModule } from '../../../common/currency/company-currency.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { ChartAccountBankSyncService } from '../chart-of-accounts/services/chart-account-bank-sync.service';
import { BankAccountsController } from './bank-accounts.controller';
import { BankAccountsService } from './bank-accounts.service';
import { BankAccountsLookupService } from './lookups/bank-accounts-lookup.service';
import { BankAccountsSupportService } from './services/bank-accounts-support.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule, CompanyCurrencyModule],
  controllers: [BankAccountsController],
  providers: [BankAccountsService, BankAccountsLookupService, BankAccountsSupportService, ChartAccountBankSyncService],
  exports: [BankAccountsService, BankAccountsLookupService],
})
export class BankAccountsModule {}
