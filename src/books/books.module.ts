import { Module } from '@nestjs/common';
import { AccountsPayableModule } from './accounts-payable/accounts-payable.module';
import { CashDisbursementModule } from './cash-disbursements/cash-disbursements.module';
import { CashReceiptModule } from './cash-receipts/cash-receipts.module';
import { GeneralJournalModule } from './general-journal/general-journal.module';
import { DeliveryReceiptModule } from './inventory/delivery-receipt/delivery-receipt.module';
import { WarehouseStockModule } from './inventory/warehouse-stock/warehouse-stock.module';
import { BankAccountsModule } from './financial-setup/bank-accounts/bank-accounts.module';
import { CashAdvanceTypesModule } from './financial-setup/cash-advance-types/cash-advance-types.module';
import { FundsModule } from './financial-setup/funds/funds.module';
import { ChartOfAccountsModule } from './financial-setup/chart-of-accounts/chart-of-accounts.module';
import { AccountDefaultsModule } from './financial-setup/account-defaults/account-defaults.module';
import { AccountingSetupModule } from './accounting-setup/accounting-setup.module';
import { CollectionTypesModule } from './financial-setup/collection-types/collection-types.module';
import { CreditDebitTypesModule } from './financial-setup/credit-debit-types/credit-debit-types.module';
import { DisbursementTypesModule } from './financial-setup/disbursement-types/disbursement-types.module';
import { DiscountsModule } from './financial-setup/discounts/discounts.module';
import { FormSignatoriesModule } from './system-administration/form-signatory/form-signatories.module';
import { ItemCategoryModule } from './item-management/item-category/item-category.module';
import { ItemVariationsModule } from './item-management/item-variations/item-variations.module';
import { ItemsModule } from './item-management/items/items.module';
import { PartiesModule } from './parties/parties.module';
import { PaymentMethodsModule } from './financial-setup/payment-methods/payment-methods.module';
import { ProjectMaintenanceModule } from './financial-setup/project-maintenance/project-maintenance.module';
import { ResponsibilityCentersModule } from './financial-setup/responsibility-centers/responsibility-centers.module';
import { ServicesModule } from './financial-setup/services/services.module';
import { PaymentTermsModule } from './financial-setup/payment-terms/payment-terms.module';
import { CurrencyDenominationModule } from './financial-setup/currency-denominations/currency-denomination.module';
import { VehicleTypeModule } from './delivery-vehicle-management/vehicle-types/vehicle-type.module';
import { UnitOfMeasurementModule } from './item-management/unit-of-measurement/unit-of-measurement.module';
import { WarehouseAccessModule } from './warehouse-management/warehouse-access/warehouse-access.module';
import { WarehouseMaintenanceModule } from './warehouse-management/warehouses/warehouse-maintenance.module';
import { WarehouseStorageModule } from './warehouse-management/warehouse-storage/warehouse-storage.module';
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
    AccountDefaultsModule,
    AccountingSetupModule,
    PaymentTermsModule,
    CurrencyDenominationModule,
    VehicleTypeModule,
    ProjectMaintenanceModule,
    ItemVariationsModule,
    ItemCategoryModule,
    UnitOfMeasurementModule,
    PaymentMethodsModule,
    DiscountsModule,
    PartiesModule,
    BankAccountsModule,
    CashAdvanceTypesModule,
    FundsModule,
    DisbursementTypesModule,
    CollectionTypesModule,
    ServicesModule,
    CreditDebitTypesModule,
    ResponsibilityCentersModule,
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
