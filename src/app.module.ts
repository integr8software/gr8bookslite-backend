import { Module } from '@nestjs/common';
import { ItemsModule } from './modules/maintenance/items/items.module';
import { CacheModule } from '@nestjs/cache-manager';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from './modules/auth/auth.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';
import { HealthModule } from './modules/health/health.module';
import { OnboardingModule } from './modules/onboarding/onboarding.module';
import { PrismaModule } from './prisma/prisma.module';
import { UsersModule } from './modules/users/users.module';
import { BillingModule } from './modules/billing/billing.module';
import { ModuleSystemsModule } from './modules/master/module-systems/module-systems.module';
import { MasterPlanAndPackagesModule } from './modules/master/plan-and-packages/master-plan-and-packages.module';
import { MasterDefaultRolesModule } from './modules/master/default-roles/master-default-roles.module';
import { WorkspaceCompaniesModule } from './modules/workspace/companies/workspace-companies.module';
import { WorkspaceUsersModule } from './modules/workspace/users/workspace-users.module';
import { WorkspaceAuditLogsModule } from './modules/workspace/audit-logs/workspace-audit-logs.module';
import { TablePreferencesModule } from './modules/table-preferences/table-preferences.module';
import { AiAssistantModule } from './modules/ai-assistant/ai-assistant.module';
import { AddressModule } from './modules/address/address.module';
import { BranchRolesModule } from './modules/company/branch-roles/branch-roles.module';
import { BranchUsersModule } from './modules/company/branch-users/branch-users.module';
import { FormSignatoriesModule } from './modules/maintenance/form-signatories/form-signatories.module';
import { ChartOfAccountsModule } from './modules/maintenance/chart-of-accounts/chart-of-accounts.module';
import { TermsMaintenanceModule } from './modules/maintenance/terms-maintenance/terms-maintenance.module';
import { ProjectMaintenanceModule } from './modules/maintenance/project-maintenance/project-maintenance.module';
import { ItemVariationsModule } from './modules/maintenance/item-variations/item-variations.module';
import { ItemCategoryModule } from './modules/maintenance/item-category/item-category.module';
import { UnitOfMeasurementModule } from './modules/maintenance/unit-of-measurement/unit-of-measurement.module';
import { PaymentTypeMaintenanceModule } from './modules/maintenance/payment-type-maintenance/payment-type-maintenance.module';
import { DiscountMaintenanceModule } from './modules/maintenance/discount-maintenance/discount-maintenance.module';
import { PartyMaintenanceModule } from './modules/maintenance/party-maintenance/party-maintenance.module';
import { BankMasterfileModule } from './modules/maintenance/bank-masterfile/bank-masterfile.module';
import { DisbursementTypeModule } from './modules/maintenance/disbursement-type/disbursement-type.module';
import { CollectionTypeModule } from './modules/maintenance/collection-type/collection-type.module';
import { ServicesMaintenanceModule } from './modules/maintenance/services-maintenance/services-maintenance.module';
import { CreditDebitMaintenanceModule } from './modules/maintenance/credit-debit-maintenance/credit-debit-maintenance.module';
import { ResponsibilityCenterModule } from './modules/maintenance/responsibility-center/responsibility-center.module';
import { TaxModule } from './modules/tax/tax.module';
import { WarehouseMaintenanceModule } from './modules/maintenance/warehouse-maintenance/warehouse-maintenance.module';
import { WarehouseAccessModule } from './modules/maintenance/warehouse-access/warehouse-access.module';
import { WarehouseStorageModule } from './modules/maintenance/warehouse-storage/warehouse-storage.module';
import { validateEnvironment } from './config/environment';
import { ApprovalManagementModule } from './modules/system-administration/approval-management/approval-management.module';
import { ApproverSetupsModule } from './modules/system-administration/approver-setups/approver-setups.module';
import { TransactionNumberSequencesModule } from './modules/system-administration/transaction-number-sequences/transaction-number-sequences.module';
import { FieldManagementModule } from './modules/system-administration/field-management/field-management.module';
import { OcrMaintenanceModule } from './modules/system-administration/ocr-maintenance/ocr-maintenance.module';
import { CustomizedReportsModule } from './modules/system-administration/customized-reports/customized-reports.module';
import { OcrModule } from './modules/ocr/ocr.module';
import { StorageModule } from './storage/storage.module';
import { AccountsPayableModule } from './modules/accounts-payable/accounts-payable.module';
import { GeneralJournalModule } from './modules/general-journal/general-journal.module';
import { SalesModule } from './modules/sales/sales.module';
import { CashReceiptModule } from './modules/cash-receipt/cash-receipt.module';
import { CashDisbursementModule } from './modules/cash-disbursement/cash-disbursement.module';
import { ReferenceModule } from './modules/reference/reference.module';
import { PurchasingModule } from './modules/purchasing/purchasing.module';
import { DeliveryReceiptModule } from './modules/inventory/delivery-receipt/delivery-receipt.module';

@Module({
  imports: [
    ItemsModule,
    ConfigModule.forRoot({
      isGlobal: true,
      validate: validateEnvironment,
    }),
    CacheModule.register({
      isGlobal: true,
      ttl: 60_000,
    }),
    ThrottlerModule.forRoot([
      {
        name: 'default',
        ttl: 60_000,
        limit: 300,
      },
    ]),
    PrismaModule,
    StorageModule,
    AuthModule,
    DashboardModule,
    HealthModule,
    OnboardingModule,
    UsersModule,
    BillingModule,
    AddressModule,
    ModuleSystemsModule,
    MasterPlanAndPackagesModule,
    MasterDefaultRolesModule,
    WorkspaceCompaniesModule,
    WorkspaceUsersModule,
    WorkspaceAuditLogsModule,
    TablePreferencesModule,
    BranchRolesModule,
    BranchUsersModule,
    FormSignatoriesModule,
    ChartOfAccountsModule,
    TermsMaintenanceModule,
    ProjectMaintenanceModule,
    ItemVariationsModule,
    ItemCategoryModule,
    UnitOfMeasurementModule,
    PaymentTypeMaintenanceModule,
    DiscountMaintenanceModule,
    PartyMaintenanceModule,
    BankMasterfileModule,
    DisbursementTypeModule,
    CollectionTypeModule,
    ServicesMaintenanceModule,
    CreditDebitMaintenanceModule,
    ResponsibilityCenterModule,
    TaxModule,
    WarehouseMaintenanceModule,
    WarehouseAccessModule,
    WarehouseStorageModule,
    ApprovalManagementModule,
    ApproverSetupsModule,
    TransactionNumberSequencesModule,
    FieldManagementModule,
    OcrMaintenanceModule,
    CustomizedReportsModule,
    OcrModule,
    AccountsPayableModule,
    GeneralJournalModule,
    SalesModule,
    CashReceiptModule,
    CashDisbursementModule,
    PurchasingModule,
    DeliveryReceiptModule,
    ReferenceModule,
    AiAssistantModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}
