import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../auth/auth.module';
import { RealtimeModule } from '../../realtime/realtime.module';
import { BillingModule } from '../../billing/billing.module';
import { WorkspaceAuditLogsModule } from '../audit-logs/workspace-audit-logs.module';
import { WorkspaceInvitationsController } from './workspace-invitations.controller';
import { WorkspaceUsersController } from './workspace-users.controller';
import { WorkspaceUsersService } from './workspace-users.service';
import { BooksCompanyProvisioningModule } from '../../../books/company-provisioning/books-company-provisioning.module';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule, BillingModule, RealtimeModule, WorkspaceAuditLogsModule, BooksCompanyProvisioningModule],
  controllers: [WorkspaceUsersController, WorkspaceInvitationsController],
  providers: [WorkspaceUsersService],
  exports: [WorkspaceUsersService],
})
export class WorkspaceUsersModule {}
