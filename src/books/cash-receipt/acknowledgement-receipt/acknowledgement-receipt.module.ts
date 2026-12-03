import { Module } from '@nestjs/common';
import { FundMaintenanceModule } from '../../maintenance/fund-maintenance/fund-maintenance.module';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { JournalVoucherModule } from '../../general-journal/journal-voucher/journal-voucher.module';
import { CashAdvanceModule } from '../../cash-disbursement/cash-advance/cash-advance.module';
import { TransactionNumberSequencesModule } from '../../../books/system-administration/transaction-number-sequences/transaction-number-sequences.module';
import { AcknowledgementReceiptController } from './acknowledgement-receipt.controller';
import { AcknowledgementReceiptService } from './acknowledgement-receipt.service';
import { AcknowledgementReceiptAccountingService } from './services/acknowledgement-receipt-accounting.service';
import { RealtimeModule } from '../../../core/realtime/realtime.module';

@Module({
  imports: [
    RealtimeModule,
    FundMaintenanceModule,
    PrismaModule,
    AccessControlModule,
    AuthModule,
    JournalVoucherModule,
    CashAdvanceModule,
    TransactionNumberSequencesModule,
  ],
  controllers: [AcknowledgementReceiptController],
  providers: [AcknowledgementReceiptService, AcknowledgementReceiptAccountingService],
})
export class AcknowledgementReceiptModule {}
