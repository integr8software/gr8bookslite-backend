import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { ApprovalManagementModule } from '../../system-administration/approval-management/approval-management.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { ServiceQuotationController } from './service-quotation.controller';
import { ServiceQuotationService } from './service-quotation.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule, ApprovalManagementModule],
  controllers: [ServiceQuotationController],
  providers: [ServiceQuotationService],
})
export class ServiceQuotationModule {}
