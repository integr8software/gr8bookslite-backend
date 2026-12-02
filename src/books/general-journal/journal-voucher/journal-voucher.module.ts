import { Module } from '@nestjs/common';
import { FundMaintenanceModule } from '../../maintenance/fund-maintenance/fund-maintenance.module';
import { CashAdvanceModule } from '../../cash-disbursement/cash-advance/cash-advance.module';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { CompanyCurrencyModule } from '../../../common/currency/company-currency.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { ChartOfAccountsModule } from '../../../books/maintenance/chart-of-accounts/chart-of-accounts.module';
import { PartyMaintenanceModule } from '../../../books/maintenance/party-maintenance/party-maintenance.module';
import { ResponsibilityCenterModule } from '../../../books/maintenance/responsibility-center/responsibility-center.module';
import { TransactionNumberSequencesModule } from '../../../books/system-administration/transaction-number-sequences/transaction-number-sequences.module';
import { JournalVoucherCopySourceService } from './copy-from/journal-voucher-copy-source.service';
import { JournalVoucherController } from './journal-voucher.controller';
import { JournalVoucherService } from './journal-voucher.service';
import { JournalVoucherAccountingService } from './services/journal-voucher-accounting.service';
import { JournalVoucherLookupService } from './services/journal-voucher-lookup.service';
import { RealtimeModule } from '../../../core/realtime/realtime.module';

@Module({
  imports: [
    RealtimeModule,
    CashAdvanceModule,
    FundMaintenanceModule,
    PrismaModule,
    CompanyCurrencyModule,
    AccessControlModule,
    AuthModule,
    ChartOfAccountsModule,
    PartyMaintenanceModule,
    ResponsibilityCenterModule,
    TransactionNumberSequencesModule,
  ],
  controllers: [JournalVoucherController],
  providers: [JournalVoucherService, JournalVoucherAccountingService, JournalVoucherLookupService, JournalVoucherCopySourceService],
  exports: [JournalVoucherCopySourceService],
})
export class JournalVoucherModule {}
