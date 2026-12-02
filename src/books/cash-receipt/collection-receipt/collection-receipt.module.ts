import { Module } from '@nestjs/common';
import { FundMaintenanceModule } from '../../maintenance/fund-maintenance/fund-maintenance.module';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { TransactionNumberSequencesModule } from '../../../books/system-administration/transaction-number-sequences/transaction-number-sequences.module';
import { CollectionReceiptController } from './collection-receipt.controller';
import { CollectionReceiptService } from './collection-receipt.service';
import { CollectionReceiptAccountingService } from './services/collection-receipt-accounting.service';
import { CollectionReceiptCopySourceService } from './copy-from/collection-receipt-copy-source.service';
import { CashAdvanceModule } from '../../cash-disbursement/cash-advance/cash-advance.module';
import { RealtimeModule } from '../../../core/realtime/realtime.module';

@Module({
  imports: [RealtimeModule, FundMaintenanceModule, PrismaModule, AccessControlModule, AuthModule, TransactionNumberSequencesModule, CashAdvanceModule],
  controllers: [CollectionReceiptController],
  providers: [CollectionReceiptService, CollectionReceiptAccountingService, CollectionReceiptCopySourceService],
})
export class CollectionReceiptModule {}
