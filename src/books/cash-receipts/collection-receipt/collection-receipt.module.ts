import { Module } from '@nestjs/common';
import { FundsModule } from '../../financial-setup/funds/funds.module';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { TransactionNumberSequencesModule } from '../../system-administration/transaction-number-sequences/transaction-number-sequences.module';
import { CollectionReceiptController } from './collection-receipt.controller';
import { CollectionReceiptService } from './collection-receipt.service';
import { CollectionReceiptAccountingService } from './services/collection-receipt-accounting.service';
import { CollectionReceiptCopySourceService } from './copy-from/collection-receipt-copy-source.service';
import { CashAdvanceModule } from '../../cash-disbursements/cash-advance/cash-advance.module';
import { RealtimeModule } from '../../../core/realtime/realtime.module';

@Module({
  imports: [RealtimeModule, FundsModule, PrismaModule, AccessControlModule, AuthModule, TransactionNumberSequencesModule, CashAdvanceModule],
  controllers: [CollectionReceiptController],
  providers: [CollectionReceiptService, CollectionReceiptAccountingService, CollectionReceiptCopySourceService],
})
export class CollectionReceiptModule {}
