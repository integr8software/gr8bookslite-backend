import { Module } from '@nestjs/common';
import { AccountsPayableModule } from './accounts-payable/accounts-payable.module';
import { CashDisbursementModule } from './cash-disbursement/cash-disbursement.module';
import { CashReceiptModule } from './cash-receipt/cash-receipt.module';
import { GeneralJournalModule } from './general-journal/general-journal.module';
import { DeliveryReceiptModule } from './inventory/delivery-receipt/delivery-receipt.module';
import { WarehouseStockModule } from './inventory/warehouse-stock/warehouse-stock.module';
import { BankMasterfileModule } from './maintenance/bank-masterfile/bank-masterfile.module';
import { CashAdvanceTypeModule } from './maintenance/cash-advance-type/cash-advance-type.module';
import { FundMaintenanceModule } from './maintenance/fund-maintenance/fund-maintenance.module';
import { ChartOfAccountsModule } from './maintenance/chart-of-accounts/chart-of-accounts.module';
import { CollectionTypeModule } from './maintenance/collection-type/collection-type.module';
import { CreditDebitMaintenanceModule } from './maintenance/credit-debit-maintenance/credit-debit-maintenance.module';
import { DisbursementTypeModule } from './maintenance/disbursement-type/disbursement-type.module';
import { DiscountMaintenanceModule } from './maintenance/discount-maintenance/discount-maintenance.module';
import { FormSignatoriesModule } from './maintenance/form-signatories/form-signatories.module';
import { ItemCategoryModule } from './maintenance/item-category/item-category.module';
import { ItemVariationsModule } from './maintenance/item-variations/item-variations.module';
import { ItemsModule } from './maintenance/items/items.module';
import { PartyMaintenanceModule } from './maintenance/party-maintenance/party-maintenance.module';
import { PaymentTypeMaintenanceModule } from './maintenance/payment-type-maintenance/payment-type-maintenance.module';
import { ProjectMaintenanceModule } from './maintenance/project-maintenance/project-maintenance.module';
import { ResponsibilityCenterModule } from './maintenance/responsibility-center/responsibility-center.module';
import { ServicesMaintenanceModule } from './maintenance/services-maintenance/services-maintenance.module';
import { TermsMaintenanceModule } from './maintenance/terms-maintenance/terms-maintenance.module';
import { CurrencyDenominationModule } from './maintenance/currency-denomination/currency-denomination.module';
import { VehicleTypeModule } from './maintenance/vehicle-type/vehicle-type.module';
import { UnitOfMeasurementModule } from './maintenance/unit-of-measurement/unit-of-measurement.module';
import { WarehouseAccessModule } from './maintenance/warehouse-access/warehouse-access.module';
import { WarehouseMaintenanceModule } from './maintenance/warehouse-maintenance/warehouse-maintenance.module';
import { WarehouseStorageModule } from './maintenance/warehouse-storage/warehouse-storage.module';
import { ApprovalManagementModule } from './system-administration/approval-management/approval-management.module';
import { ApproverSetupsModule } from './system-administration/approver-setups/approver-setups.module';
import { CustomizedReportsModule } from './system-administration/customized-reports/customized-reports.module';
import { FieldManagementModule } from './system-administration/field-management/field-management.module';
import { ModuleSettingsModule } from './system-administration/module-settings/module-settings.module';
import { OcrMaintenanceModule } from './system-administration/ocr-maintenance/ocr-maintenance.module';
import { TransactionNumberSequencesModule } from './system-administration/transaction-number-sequences/transaction-number-sequences.module';
import { PurchasingModule } from './purchasing/purchasing.module';
import { SalesModule } from './sales/sales.module';
import { TaxModule } from './tax/tax.module';
import { OcrModule } from './ocr/ocr.module';
import { AiAssistantModule } from './ai-assistant/ai-assistant.module';
import { BooksCompanyProvisioningModule } from './company-provisioning/books-company-provisioning.module';
import { ImportHistoryModule } from './import-history/import-history.module';
import { QueryGeneratorModule } from './others/query-generator/query-generator.module';

@Module({
  imports: [
    BooksCompanyProvisioningModule,
    ImportHistoryModule,
    QueryGeneratorModule,
    ItemsModule,
    FormSignatoriesModule,
    ChartOfAccountsModule,
    TermsMaintenanceModule,
    CurrencyDenominationModule,
    VehicleTypeModule,
    ProjectMaintenanceModule,
    ItemVariationsModule,
    ItemCategoryModule,
    UnitOfMeasurementModule,
    PaymentTypeMaintenanceModule,
    DiscountMaintenanceModule,
    PartyMaintenanceModule,
    BankMasterfileModule,
    CashAdvanceTypeModule,
    FundMaintenanceModule,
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
    ModuleSettingsModule,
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
    WarehouseStockModule,
    AiAssistantModule,
  ],
})
export class BooksModule {}
