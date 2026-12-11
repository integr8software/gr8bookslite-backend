import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { FundsModule } from '../../financial-setup/funds/funds.module';
import { CashAdvanceModule } from '../../cash-disbursements/cash-advance/cash-advance.module';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { CompanyCurrencyModule } from '../../../common/currency/company-currency.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { ChartOfAccountsModule } from '../../financial-setup/chart-of-accounts/chart-of-accounts.module';
import { PartiesModule } from '../../parties/parties.module';
import { ResponsibilityCentersModule } from '../../financial-setup/responsibility-centers/responsibility-centers.module';
import { TransactionNumberSequencesModule } from '../../system-administration/transaction-number-sequences/transaction-number-sequences.module';
import { JournalVoucherCopySourceService } from './copy-from/journal-voucher-copy-source.service';
import { JournalVoucherController } from './journal-voucher.controller';
import { JournalVoucherService } from './journal-voucher.service';
import { JournalVoucherAccountingService } from './services/journal-voucher-accounting.service';
import { JournalVoucherLookupService } from './services/journal-voucher-lookup.service';
import { JournalVoucherImportAnalysisService } from './journal-voucher-import-analysis.service';
import { RealtimeModule } from '../../../core/realtime/realtime.module';

@Module({
  imports: [
    RealtimeModule,
    CashAdvanceModule,
    ConfigModule,
    FundsModule,
    PrismaModule,
    CompanyCurrencyModule,
    AccessControlModule,
    AuthModule,
    ChartOfAccountsModule,
    PartiesModule,
    ResponsibilityCentersModule,
    TransactionNumberSequencesModule,
  ],
  controllers: [JournalVoucherController],
  providers: [
    JournalVoucherService,
    JournalVoucherAccountingService,
    JournalVoucherLookupService,
    JournalVoucherCopySourceService,
    JournalVoucherImportAnalysisService,
  ],
  exports: [JournalVoucherCopySourceService],
})
export class JournalVoucherModule {}
