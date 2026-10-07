import { Module } from '@nestjs/common';
import { AdvancesToSuppliersModule } from './advances-to-suppliers/advances-to-suppliers.module';
import { CashAdvanceModule } from './cash-advance/cash-advance.module';
import { CashVoucherModule } from './cash-voucher/cash-voucher.module';
import { DisbursementVoucherModule } from './disbursement-voucher/disbursement-voucher.module';
import { PettyCashVoucherModule } from './petty-cash-voucher/petty-cash-voucher.module';
import { PettyCashReplenishmentModule } from './petty-cash-replenishment/petty-cash-replenishment.module';
import { RevolvingFundModule } from './revolving-fund/revolving-fund.module';
import { RevolvingFundReplenishmentModule } from './revolving-fund-replenishment/revolving-fund-replenishment.module';
import { RequestForPaymentModule } from './request-for-payment/request-for-payment.module';
import { PettyCashCountSheetModule } from './petty-cash-count-sheet/petty-cash-count-sheet.module';

@Module({
  imports: [
    AdvancesToSuppliersModule,
    CashAdvanceModule,
    CashVoucherModule,
    DisbursementVoucherModule,
    PettyCashVoucherModule,
    PettyCashReplenishmentModule,
    PettyCashCountSheetModule,
    RevolvingFundModule,
    RevolvingFundReplenishmentModule,
    RequestForPaymentModule,
  ],
  exports: [
    AdvancesToSuppliersModule,
    CashAdvanceModule,
    CashVoucherModule,
    DisbursementVoucherModule,
    PettyCashVoucherModule,
    PettyCashReplenishmentModule,
    PettyCashCountSheetModule,
    RevolvingFundModule,
    RevolvingFundReplenishmentModule,
    RequestForPaymentModule,
  ],
})
export class CashDisbursementModule {}
