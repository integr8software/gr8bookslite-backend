import { Module } from '@nestjs/common';
import { FundsModule } from '../../financial-setup/funds/funds.module';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { CompanyCurrencyModule } from '../../../common/currency/company-currency.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { AccountsPayableVoucherModule } from '../../accounts-payable/accounts-payable-voucher/accounts-payable-voucher.module';
import { JournalVoucherModule } from '../../general-journal/journal-voucher/journal-voucher.module';
import { AdvancesToSuppliersModule } from '../advances-to-suppliers/advances-to-suppliers.module';
import { CashAdvanceModule } from '../cash-advance/cash-advance.module';
import { PettyCashReplenishmentModule } from '../petty-cash-replenishment/petty-cash-replenishment.module';
import { RevolvingFundReplenishmentModule } from '../revolving-fund-replenishment/revolving-fund-replenishment.module';
import { RequestForPaymentModule } from '../request-for-payment/request-for-payment.module';
import { RealtimeModule } from '../../../core/realtime/realtime.module';
import { TablePreferencesModule } from '../../../core/table-preferences/table-preferences.module';
import { TransactionNumberSequencesModule } from '../../system-administration/transaction-number-sequences/transaction-number-sequences.module';
import { CashVoucherController } from './cash-voucher.controller';
import { CashVoucherService } from './cash-voucher.service';
import { CashVoucherAccountingService } from './services/cash-voucher-accounting.service';
import { CashVoucherCashReleaseService } from './services/cash-voucher-cash-release.service';
import { ModuleSettingsModule } from '../../system-administration/module-settings/module-settings.module';
import { CashVoucherSettingsController } from './settings/cash-voucher-settings.controller';
import { CashVoucherSettingsService } from './settings/cash-voucher-settings.service';

@Module({
  imports: [
    PrismaModule,
    RealtimeModule,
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
    FundsModule,
    TablePreferencesModule,
    TransactionNumberSequencesModule,
    ModuleSettingsModule,
  ],
  controllers: [CashVoucherController, CashVoucherSettingsController],
  providers: [CashVoucherService, CashVoucherAccountingService, CashVoucherCashReleaseService, CashVoucherSettingsService],
  exports: [CashVoucherService, CashVoucherAccountingService, CashVoucherCashReleaseService],
})
export class CashVoucherModule {}
