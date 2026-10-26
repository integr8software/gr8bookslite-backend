import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { StorageModule } from '../../../storage/storage.module';
import { AuthModule } from '../../auth/auth.module';
import { BillingModule } from '../../billing/billing.module';
import { ReferenceModule } from '../../../core/reference/reference.module';
import { WorkspaceAuditLogsModule } from '../../../core/workspace/audit-logs/workspace-audit-logs.module';
import { WorkspaceUsersModule } from '../users/workspace-users.module';
import { BooksCompanyProvisioningModule } from '../../../books/company-provisioning/books-company-provisioning.module';
import { WorkspaceCompanyLogoStorageService } from './services/workspace-company-logo-storage.service';
import { WorkspaceCompaniesController } from './workspace-companies.controller';
import { WorkspaceCompaniesService } from './workspace-companies.service';

@Module({
  imports: [
    PrismaModule,
    AccessControlModule,
    AuthModule,
    BillingModule,
    ReferenceModule,
    StorageModule,
    WorkspaceAuditLogsModule,
    WorkspaceUsersModule,
    BooksCompanyProvisioningModule,
  ],
  controllers: [WorkspaceCompaniesController],
  providers: [WorkspaceCompaniesService, WorkspaceCompanyLogoStorageService],
  exports: [WorkspaceCompaniesService],
})
export class WorkspaceCompaniesModule {}
