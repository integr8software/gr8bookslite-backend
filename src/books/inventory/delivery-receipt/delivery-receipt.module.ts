import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { ApprovalManagementModule } from '../../system-administration/approval-management/approval-management.module';
import { DeliveryReceiptController } from './delivery-receipt.controller';
import { DeliveryReceiptService } from './delivery-receipt.service';
import { ReceivingReportStockController } from './receiving-report-stock.controller';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule, ApprovalManagementModule],
  controllers: [DeliveryReceiptController, ReceivingReportStockController],
  providers: [DeliveryReceiptService],
})
export class DeliveryReceiptModule {}
