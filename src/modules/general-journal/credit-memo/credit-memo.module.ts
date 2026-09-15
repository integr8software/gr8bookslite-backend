import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { CompanyCurrencyModule } from '../../../common/currency/company-currency.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../auth/auth.module';
import { ChartOfAccountsModule } from '../../maintenance/chart-of-accounts/chart-of-accounts.module';
import { PartyMaintenanceModule } from '../../maintenance/party-maintenance/party-maintenance.module';
import { ResponsibilityCenterModule } from '../../maintenance/responsibility-center/responsibility-center.module';
import { TransactionNumberSequencesModule } from '../../system-administration/transaction-number-sequences/transaction-number-sequences.module';
import { CreditMemoController } from './credit-memo.controller';
import { CreditMemoService } from './credit-memo.service';
import { CreditMemoAccountingService } from './services/credit-memo-accounting.service';
import { CreditMemoLookupService } from './services/credit-memo-lookup.service';

@Module({
  imports: [
    PrismaModule,
    CompanyCurrencyModule,
    AccessControlModule,
    AuthModule,
    ChartOfAccountsModule,
    PartyMaintenanceModule,
    ResponsibilityCenterModule,
    TransactionNumberSequencesModule,
  ],
  controllers: [CreditMemoController],
  providers: [CreditMemoService, CreditMemoAccountingService, CreditMemoLookupService],
  exports: [CreditMemoService],
})
export class CreditMemoModule {}
