import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { CompanyCurrencyModule } from '../../../common/currency/company-currency.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { ChartOfAccountsModule } from '../../../books/maintenance/chart-of-accounts/chart-of-accounts.module';
import { PartyMaintenanceModule } from '../../../books/maintenance/party-maintenance/party-maintenance.module';
import { ResponsibilityCenterModule } from '../../../books/maintenance/responsibility-center/responsibility-center.module';
import { TransactionNumberSequencesModule } from '../../../books/system-administration/transaction-number-sequences/transaction-number-sequences.module';
import { DebitMemoController } from './debit-memo.controller';
import { DebitMemoService } from './debit-memo.service';
import { DebitMemoAccountingService } from './services/debit-memo-accounting.service';
import { DebitMemoLookupService } from './services/debit-memo-lookup.service';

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
  controllers: [DebitMemoController],
  providers: [DebitMemoService, DebitMemoAccountingService, DebitMemoLookupService],
  exports: [DebitMemoService],
})
export class DebitMemoModule {}
