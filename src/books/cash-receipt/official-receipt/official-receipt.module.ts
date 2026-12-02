import { Module } from '@nestjs/common';
import { FundMaintenanceModule } from '../../maintenance/fund-maintenance/fund-maintenance.module';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { JournalVoucherModule } from '../../general-journal/journal-voucher/journal-voucher.module';
import { TransactionNumberSequencesModule } from '../../../books/system-administration/transaction-number-sequences/transaction-number-sequences.module';
import { OfficialReceiptController } from './official-receipt.controller';
import { OfficialReceiptService } from './official-receipt.service';
import { OfficialReceiptAccountingService } from './services/official-receipt-accounting.service';
import { CashAdvanceModule } from '../../cash-disbursement/cash-advance/cash-advance.module';
import { RealtimeModule } from '../../../core/realtime/realtime.module';

@Module({
  imports: [
    RealtimeModule,
    FundMaintenanceModule,
    PrismaModule,
    AccessControlModule,
    AuthModule,
    JournalVoucherModule,
    TransactionNumberSequencesModule,
    CashAdvanceModule,
  ],
  controllers: [OfficialReceiptController],
  providers: [OfficialReceiptService, OfficialReceiptAccountingService],
})
export class OfficialReceiptModule {}
