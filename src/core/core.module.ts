import { Module } from '@nestjs/common';
import { BooksContextModule } from './access/books-context.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { BranchRolesModule } from './company/branch-roles/branch-roles.module';
import { BranchUsersModule } from './company/branch-users/branch-users.module';
import { AuthModule } from './auth/auth.module';
import { BillingModule } from './billing/billing.module';
import { MasterDefaultRolesModule } from './master/default-roles/master-default-roles.module';
import { ModuleSystemsModule } from './master/module-systems/module-systems.module';
import { MasterPlanAndPackagesModule } from './master/plan-and-packages/master-plan-and-packages.module';
import { MasterAnnouncementsModule } from './master/announcements/master-announcements.module';
import { OnboardingModule } from './onboarding/onboarding.module';
import { UsersModule } from './users/users.module';
import { WorkspaceAuditLogsModule } from './workspace/audit-logs/workspace-audit-logs.module';
import { WorkspaceCompaniesModule } from './workspace/companies/workspace-companies.module';
import { WorkspaceUsersModule } from './workspace/users/workspace-users.module';
import { AddressModule } from './address/address.module';
import { ReferenceModule } from './reference/reference.module';
import { TablePreferencesModule } from './table-preferences/table-preferences.module';
import { NotificationsModule } from './notifications/notifications.module';

@Module({
  imports: [
    BooksContextModule,
    AuthModule,
    UsersModule,
    WorkspaceCompaniesModule,
    WorkspaceUsersModule,
    WorkspaceAuditLogsModule,
    BranchRolesModule,
    BranchUsersModule,
    BillingModule,
    OnboardingModule,
    ModuleSystemsModule,
    MasterPlanAndPackagesModule,
    MasterDefaultRolesModule,
    DashboardModule,
    AddressModule,
    ReferenceModule,
    TablePreferencesModule,
    NotificationsModule,
    MasterAnnouncementsModule,
  ],
  exports: [AuthModule, UsersModule, BillingModule, BooksContextModule, NotificationsModule, MasterAnnouncementsModule],
})
export class CoreModule {}
