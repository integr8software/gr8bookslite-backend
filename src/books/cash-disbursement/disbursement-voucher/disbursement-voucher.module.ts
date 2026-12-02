import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { CompanyCurrencyModule } from '../../../common/currency/company-currency.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { FundMaintenanceModule } from '../../maintenance/fund-maintenance/fund-maintenance.module';
import { AccountsPayableVoucherModule } from '../../accounts-payable/accounts-payable-voucher/accounts-payable-voucher.module';
import { JournalVoucherModule } from '../../general-journal/journal-voucher/journal-voucher.module';
import { AdvancesToSuppliersModule } from '../advances-to-suppliers/advances-to-suppliers.module';
import { CashAdvanceModule } from '../cash-advance/cash-advance.module';
import { PettyCashReplenishmentModule } from '../petty-cash-replenishment/petty-cash-replenishment.module';
import { RevolvingFundReplenishmentModule } from '../revolving-fund-replenishment/revolving-fund-replenishment.module';
import { RequestForPaymentModule } from '../request-for-payment/request-for-payment.module';
import { TablePreferencesModule } from '../../../core/table-preferences/table-preferences.module';
import { TransactionNumberSequencesModule } from '../../../books/system-administration/transaction-number-sequences/transaction-number-sequences.module';
import { DisbursementVoucherController } from './disbursement-voucher.controller';
import { DisbursementVoucherService } from './disbursement-voucher.service';
import { DisbursementVoucherAccountingService } from './services/disbursement-voucher-accounting.service';
import { DisbursementVoucherImportAnalysisService } from './disbursement-voucher-import-analysis.service';
import { DisbursementVoucherCheckReleaseService } from './services/disbursement-voucher-check-release.service';
import { RealtimeModule } from '../../../core/realtime/realtime.module';

@Module({
  imports: [
    RealtimeModule,
    PrismaModule,
    ConfigModule,
    CompanyCurrencyModule,
    AccessControlModule,
    AuthModule,
    AccountsPayableVoucherModule,
    JournalVoucherModule,
    AdvancesToSuppliersModule,
    CashAdvanceModule,
    PettyCashReplenishmentModule,
    RevolvingFundReplenishmentModule,
    RequestForPaymentModule,
    FundMaintenanceModule,
    TablePreferencesModule,
    TransactionNumberSequencesModule,
  ],
  controllers: [DisbursementVoucherController],
  providers: [
    DisbursementVoucherService,
    DisbursementVoucherAccountingService,
    DisbursementVoucherImportAnalysisService,
    DisbursementVoucherCheckReleaseService,
  ],
  exports: [DisbursementVoucherService, DisbursementVoucherAccountingService, DisbursementVoucherCheckReleaseService],
})
export class DisbursementVoucherModule {}
