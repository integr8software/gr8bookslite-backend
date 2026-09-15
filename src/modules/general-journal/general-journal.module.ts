import { Module } from '@nestjs/common';
import { CreditMemoModule } from './credit-memo/credit-memo.module';
import { DebitMemoModule } from './debit-memo/debit-memo.module';
import { JournalVoucherModule } from './journal-voucher/journal-voucher.module';

@Module({
  imports: [JournalVoucherModule, CreditMemoModule, DebitMemoModule],
})
export class GeneralJournalModule {}
