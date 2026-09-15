import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { CompanyCurrencyModule } from '../../../common/currency/company-currency.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../auth/auth.module';
import { ChartOfAccountsModule } from '../../maintenance/chart-of-accounts/chart-of-accounts.module';
import { PartyMaintenanceModule } from '../../maintenance/party-maintenance/party-maintenance.module';
import { ResponsibilityCenterModule } from '../../maintenance/responsibility-center/responsibility-center.module';
import { TransactionNumberSequencesModule } from '../../system-administration/transaction-number-sequences/transaction-number-sequences.module';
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
