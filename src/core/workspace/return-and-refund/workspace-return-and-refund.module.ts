import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../auth/auth.module';
import { WorkspaceAuditLogsModule } from '../audit-logs/workspace-audit-logs.module';
import { WorkspaceCompaniesModule } from '../companies/workspace-companies.module';
import { BillingReturnTargetService } from './services/billing-return-target.service';
import { WorkspaceReturnAndRefundController } from './workspace-return-and-refund.controller';
import { WorkspaceReturnAndRefundService } from './workspace-return-and-refund.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule, WorkspaceCompaniesModule, WorkspaceAuditLogsModule],
  controllers: [WorkspaceReturnAndRefundController],
  providers: [WorkspaceReturnAndRefundService, BillingReturnTargetService],
  exports: [WorkspaceReturnAndRefundService, BillingReturnTargetService],
})
export class WorkspaceReturnAndRefundModule {}
