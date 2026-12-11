import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../auth/auth.module';
import { BillingModule } from '../../billing/billing.module';
import { WorkspaceAuditLogsModule } from '../../workspace/audit-logs/workspace-audit-logs.module';
import { WorkspaceReturnAndRefundModule } from '../../workspace/return-and-refund/workspace-return-and-refund.module';
import { MasterRefundRequestsController } from './master-refund-requests.controller';
import { MasterRefundRequestsService } from './master-refund-requests.service';

@Module({
  imports: [PrismaModule, AuthModule, AccessControlModule, BillingModule, WorkspaceAuditLogsModule, WorkspaceReturnAndRefundModule],
  controllers: [MasterRefundRequestsController],
  providers: [MasterRefundRequestsService],
})
export class MasterRefundRequestsModule {}
