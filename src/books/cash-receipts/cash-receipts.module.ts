import { Module } from '@nestjs/common';
import { AcknowledgementReceiptModule } from './acknowledgement-receipt/acknowledgement-receipt.module';
import { CollectionReceiptModule } from './collection-receipt/collection-receipt.module';
import { OfficialReceiptModule } from './official-receipt/official-receipt.module';
import { ProvisionalReceiptModule } from './provisional-receipt/provisional-receipt.module';
import { BankDepositModule } from './bank-deposit/bank-deposit.module';
import { BankReconciliationModule } from './bank-reconciliation/bank-reconciliation.module';
import { PostDatedCheckModule } from './post-dated-check/post-dated-check.module';

@Module({
  imports: [
    OfficialReceiptModule,
    CollectionReceiptModule,
    AcknowledgementReceiptModule,
    ProvisionalReceiptModule,
    BankDepositModule,
    BankReconciliationModule,
    PostDatedCheckModule,
  ],
})
export class CashReceiptModule {}
