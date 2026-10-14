import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { ApprovalManagementModule } from '../../../books/system-administration/approval-management/approval-management.module';
import { SalesQuotationController } from './sales-quotation.controller';
import { SalesQuotationService } from './sales-quotation.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule, ApprovalManagementModule],
  controllers: [SalesQuotationController],
  providers: [SalesQuotationService],
})
export class SalesQuotationModule {}
