import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../auth/auth.module';
import { BillingModule } from '../../billing/billing.module';
import { WorkspaceAuditLogsModule } from '../audit-logs/workspace-audit-logs.module';
import { WorkspaceCompaniesModule } from '../companies/workspace-companies.module';
import { WorkspaceBillingSubscriptionsController } from './workspace-billing-subscriptions.controller';
import { WorkspaceBillingSubscriptionsService } from './workspace-billing-subscriptions.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule, BillingModule, WorkspaceCompaniesModule, WorkspaceAuditLogsModule],
  controllers: [WorkspaceBillingSubscriptionsController],
  providers: [WorkspaceBillingSubscriptionsService],
  exports: [WorkspaceBillingSubscriptionsService],
})
export class WorkspaceBillingSubscriptionsModule {}
