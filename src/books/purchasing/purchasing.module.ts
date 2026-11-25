import { Module } from '@nestjs/common';
import { PurchaseRequestModule } from './purchase-request/purchase-request.module';
import { PurchaseOrderModule } from './purchase-order/purchase-order.module';
import { PurchaseJournalModule } from './purchase-journal/purchase-journal.module';

@Module({
  imports: [PurchaseRequestModule, PurchaseOrderModule, PurchaseJournalModule],
})
export class PurchasingModule {}
