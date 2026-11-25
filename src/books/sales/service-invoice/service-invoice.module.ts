import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { TransactionNumberSequencesModule } from '../../../books/system-administration/transaction-number-sequences/transaction-number-sequences.module';
import { ApprovalManagementModule } from '../../system-administration/approval-management/approval-management.module';
import { ServiceInvoiceController } from './service-invoice.controller';
import { ServiceInvoiceService } from './service-invoice.service';
import { ServiceInvoiceAccountingService } from './services/service-invoice-accounting.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule, TransactionNumberSequencesModule, ApprovalManagementModule],
  controllers: [ServiceInvoiceController],
  providers: [ServiceInvoiceService, ServiceInvoiceAccountingService],
})
export class ServiceInvoiceModule {}
