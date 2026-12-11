import { Module } from '@nestjs/common';
import { BooksContextModule } from './access/books-context.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { BranchRolesModule } from './company/branch-roles/branch-roles.module';
import { BranchUsersModule } from './company/branch-users/branch-users.module';
import { AnnouncementsModule } from './announcements/announcements.module';
import { AuthModule } from './auth/auth.module';
import { BillingModule } from './billing/billing.module';
import { MasterDefaultRolesModule } from './master/default-roles/master-default-roles.module';
import { ModuleSystemsModule } from './master/module-systems/module-systems.module';
import { MasterAddOnsModule } from './master/add-ons/master-add-ons.module';
import { MasterAnnouncementsModule } from './master/announcements/master-announcements.module';
import { MasterRefundRequestsModule } from './master/refund-requests/master-refund-requests.module';
import { MasterPlanAndPackagesModule } from './master/plan-and-packages/master-plan-and-packages.module';
import { OnboardingModule } from './onboarding/onboarding.module';
import { RealtimeModule } from './realtime/realtime.module';
import { UsersModule } from './users/users.module';
import { WorkspaceAuditLogsModule } from './workspace/audit-logs/workspace-audit-logs.module';
import { WorkspaceBillingSubscriptionsModule } from './workspace/billing-subscriptions/workspace-billing-subscriptions.module';
import { WorkspaceCompaniesModule } from './workspace/companies/workspace-companies.module';
import { WorkspaceReturnAndRefundModule } from './workspace/return-and-refund/workspace-return-and-refund.module';
import { WorkspaceUsersModule } from './workspace/users/workspace-users.module';
import { AddressModule } from './address/address.module';
import { ReferenceModule } from './reference/reference.module';
import { TablePreferencesModule } from './table-preferences/table-preferences.module';

@Module({
  imports: [
    BooksContextModule,
    AuthModule,
    UsersModule,
    WorkspaceCompaniesModule,
    WorkspaceBillingSubscriptionsModule,
    WorkspaceReturnAndRefundModule,
    WorkspaceUsersModule,
    WorkspaceAuditLogsModule,
    BranchRolesModule,
    BranchUsersModule,
    BillingModule,
    OnboardingModule,
    ModuleSystemsModule,
    MasterPlanAndPackagesModule,
    MasterAddOnsModule,
    MasterRefundRequestsModule,
    MasterAnnouncementsModule,
    AnnouncementsModule,
    MasterDefaultRolesModule,
    DashboardModule,
    AddressModule,
    ReferenceModule,
    TablePreferencesModule,
    RealtimeModule,
  ],
  exports: [AuthModule, UsersModule, BillingModule, BooksContextModule],
})
export class CoreModule {}
