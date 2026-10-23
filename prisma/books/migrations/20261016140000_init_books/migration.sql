-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "CashAdvanceLiquidationStatus" AS ENUM ('DRAFT', 'FOR_REVIEW', 'FOR_APPROVAL', 'RETURNED_FOR_CORRECTION', 'APPROVED', 'POSTED', 'REJECTED', 'REVERSED');

-- CreateEnum
CREATE TYPE "CashAdvanceSettlementDocumentPurpose" AS ENUM ('ADVANCE_RELEASE', 'REIMBURSEMENT', 'REFUND');

-- CreateEnum
CREATE TYPE "CashAdvanceStatus" AS ENUM ('DRAFT', 'FOR_APPROVAL', 'POSTED', 'DISAPPROVED', 'CANCELLED', 'CLOSED');

-- CreateEnum
CREATE TYPE "PettyCashVoucherStatus" AS ENUM ('DRAFT', 'FOR_APPROVAL', 'SAVED', 'DISAPPROVED', 'CANCELLED', 'CLOSED');

-- CreateEnum
CREATE TYPE "PettyCashReplenishmentStatus" AS ENUM ('DRAFT', 'FOR_APPROVAL', 'SAVED', 'DISAPPROVED', 'CANCELLED', 'CLOSED');

-- CreateEnum
CREATE TYPE "RevolvingFundStatus" AS ENUM ('DRAFT', 'FOR_APPROVAL', 'SAVED', 'DISAPPROVED', 'CANCELLED', 'CLOSED');

-- CreateEnum
CREATE TYPE "RevolvingFundReplenishmentStatus" AS ENUM ('DRAFT', 'FOR_APPROVAL', 'SAVED', 'DISAPPROVED', 'CANCELLED', 'CLOSED');

-- CreateEnum
CREATE TYPE "RequestForPaymentStatus" AS ENUM ('DRAFT', 'FOR_APPROVAL', 'APPROVED', 'DISAPPROVED', 'CANCELLED', 'CLOSED');

-- CreateEnum
CREATE TYPE "JournalVoucherStatus" AS ENUM ('DRAFT', 'FOR_APPROVAL', 'POSTED', 'DISAPPROVED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "CashVoucherStatus" AS ENUM ('DRAFT', 'FOR_APPROVAL', 'POSTED', 'DISAPPROVED', 'CANCELLED', 'CLOSED');

-- CreateEnum
CREATE TYPE "DisbursementVoucherStatus" AS ENUM ('DRAFT', 'FOR_APPROVAL', 'POSTED', 'DISAPPROVED', 'CANCELLED', 'CLOSED');

-- CreateEnum
CREATE TYPE "ItemBasicInfoStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "TransactionNumberInputMode" AS ENUM ('AUTO', 'MANUAL');

-- CreateEnum
CREATE TYPE "TransactionNumberStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "ChartAccountLevel" AS ENUM ('MAJOR', 'SUB1', 'SUB2', 'SUB3', 'SPECIFIC');

-- CreateEnum
CREATE TYPE "ChartAccountType" AS ENUM ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE');

-- CreateEnum
CREATE TYPE "AccountNature" AS ENUM ('DEBIT', 'CREDIT');

-- CreateEnum
CREATE TYPE "ChartAccountStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "ServiceAccountSetupMode" AS ENUM ('AUTO', 'EXISTING');

-- CreateEnum
CREATE TYPE "ServiceMaintenanceType" AS ENUM ('PURCHASES', 'SALES');

-- CreateEnum
CREATE TYPE "DefaultAccountUsageType" AS ENUM ('PARENT', 'POSTING', 'SELECTION_GROUP');

-- CreateEnum
CREATE TYPE "DefaultAccountTemplateType" AS ENUM ('EXPENSE', 'COLLECTION', 'FIXED_ASSET');

-- CreateEnum
CREATE TYPE "TermType" AS ENUM ('CREDIT');

-- CreateEnum
CREATE TYPE "TermDateMode" AS ENUM ('DAY', 'MONTH', 'YEAR');

-- CreateEnum
CREATE TYPE "TermStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "ProjectMaintenanceStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "ItemAttributeUsage" AS ENUM ('ITEM_DETAIL', 'STOCK_CLASSIFICATION', 'VARIANT');

-- CreateEnum
CREATE TYPE "ItemAttributeStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "ItemAttributeValueStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "ItemCategoryAccountingSetupMode" AS ENUM ('INHERIT', 'AUTO_CREATE');

-- CreateEnum
CREATE TYPE "ItemCategoryStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "WarehouseStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "WarehouseBranchAvailabilityMode" AS ENUM ('ALL', 'SPECIFIC', 'EXCEPT');

-- CreateEnum
CREATE TYPE "WarehouseAccessLevel" AS ENUM ('VIEWER', 'PICKER', 'MANAGER');

-- CreateEnum
CREATE TYPE "WarehouseAccessPermission" AS ENUM ('VIEW_STOCK', 'RECEIVE_STOCK', 'ISSUE_STOCK', 'TRANSFER_STOCK', 'ADJUST_STOCK', 'MANAGE_LOCATIONS', 'VIEW_HISTORY');

-- CreateEnum
CREATE TYPE "WarehouseAccessStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "UnitOfMeasurementQuantityMode" AS ENUM ('INTEGER', 'FLOAT');

-- CreateEnum
CREATE TYPE "UnitOfMeasurementStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "PaymentTypeClassification" AS ENUM ('BANK_TRANSFER', 'CHECK', 'DIGITAL_WALLET', 'DEBIT_MEMO');

-- CreateEnum
CREATE TYPE "PaymentTypeStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "BankAccountType" AS ENUM ('CHECKING', 'SAVINGS', 'CURRENT', 'TIME_DEPOSIT', 'CREDIT_CARD');

-- CreateEnum
CREATE TYPE "DiscountType" AS ENUM ('SALES', 'PURCHASES');

-- CreateEnum
CREATE TYPE "DiscountValueType" AS ENUM ('PERCENTAGE', 'FIXED');

-- CreateEnum
CREATE TYPE "DiscountStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "ResponsibilityCenterCategory" AS ENUM ('CORPORATE', 'DIVISION', 'DEPARTMENT', 'SECTION', 'TEAM', 'BRANCH', 'BUILDING', 'PROJECT', 'BUSINESS_UNIT', 'REGION', 'SALESMAN', 'WAREHOUSE', 'OUTLET', 'SALES_TERRITORY', 'FLEET');

-- CreateEnum
CREATE TYPE "ResponsibilityCenterFinancialType" AS ENUM ('COST_CENTER', 'PROFIT_CENTER', 'REVENUE_CENTER', 'INVESTMENT_CENTER');

-- CreateEnum
CREATE TYPE "ResponsibilityCenterTrackingBehavior" AS ENUM ('EXPENSES', 'REVENUE', 'REVENUE_AND_EXPENSES', 'REVENUE_EXPENSES_AND_ASSETS');

-- CreateEnum
CREATE TYPE "ResponsibilityCenterStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "PartyClassification" AS ENUM ('INDIVIDUAL', 'NON_INDIVIDUAL');

-- CreateEnum
CREATE TYPE "TaxStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "PartyType" AS ENUM ('VENDOR', 'CUSTOMER', 'EMPLOYEE', 'MEMBER');

-- CreateEnum
CREATE TYPE "PartyStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "TaxTransactionScope" AS ENUM ('SALE', 'PURCHASE', 'BOTH');

-- CreateEnum
CREATE TYPE "TaxPostingEvent" AS ENUM ('RECOGNITION', 'SETTLEMENT', 'REFUND', 'REVERSAL', 'ADJUSTMENT');

-- CreateEnum
CREATE TYPE "TaxEntrySide" AS ENUM ('DEBIT', 'CREDIT');

-- CreateEnum
CREATE TYPE "TaxAmountSource" AS ENUM ('TAX_AMOUNT', 'RECOVERABLE_AMOUNT', 'WITHHELD_AMOUNT');

-- CreateEnum
CREATE TYPE "AdvanceToSupplierStatus" AS ENUM ('DRAFT', 'FOR_APPROVAL', 'POSTED', 'DISAPPROVED', 'CANCELLED', 'CLOSED');

-- CreateEnum
CREATE TYPE "AdvanceToSupplierPaymentType" AS ENUM ('PERCENTAGE', 'FIXED_AMOUNT');

-- CreateEnum
CREATE TYPE "PurchaseRequestStatus" AS ENUM ('DRAFT', 'FOR_APPROVAL', 'POSTED', 'DISAPPROVED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PurchaseOrderStatus" AS ENUM ('DRAFT', 'FOR_APPROVAL', 'POSTED', 'DISAPPROVED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AccountsPayableVoucherStatus" AS ENUM ('DRAFT', 'FOR_APPROVAL', 'POSTED', 'DISAPPROVED', 'CANCELLED', 'CLOSED');

-- CreateEnum
CREATE TYPE "AccountsPayableVoucherPayableType" AS ENUM ('TRADE_PAYABLE', 'NON_TRADE_PAYABLE', 'EMPLOYEE_PAYABLE', 'TAX_PAYABLE', 'ACCRUED_PAYABLE');

-- CreateEnum
CREATE TYPE "CreditMemoStatus" AS ENUM ('DRAFT', 'FOR_APPROVAL', 'POSTED', 'DISAPPROVED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "DebitMemoStatus" AS ENUM ('DRAFT', 'FOR_APPROVAL', 'POSTED', 'DISAPPROVED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "CreditDebitMemoKind" AS ENUM ('Credit', 'Debit');

-- CreateEnum
CREATE TYPE "CreditDebitMemoStatus" AS ENUM ('Active', 'Inactive');

-- CreateEnum
CREATE TYPE "ServiceInvoiceStatus" AS ENUM ('DRAFT', 'FOR_APPROVAL', 'DISAPPROVED', 'POSTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "OfficialReceiptStatus" AS ENUM ('DRAFT', 'FOR_APPROVAL', 'DISAPPROVED', 'POSTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "CollectionReceiptStatus" AS ENUM ('DRAFT', 'FOR_APPROVAL', 'DISAPPROVED', 'POSTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AcknowledgementReceiptStatus" AS ENUM ('DRAFT', 'FOR_APPROVAL', 'DISAPPROVED', 'POSTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ProvisionalReceiptStatus" AS ENUM ('DRAFT', 'FOR_APPROVAL', 'DISAPPROVED', 'POSTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "BillingInvoiceStatus" AS ENUM ('DRAFT', 'FOR_APPROVAL', 'DISAPPROVED', 'POSTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "BillingStatus" AS ENUM ('DRAFT', 'FOR_APPROVAL', 'DISAPPROVED', 'POSTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "BillingStatementStatus" AS ENUM ('DRAFT', 'FOR_APPROVAL', 'DISAPPROVED', 'POSTED', 'CANCELLED');

-- CreateTable
CREATE TABLE "cash_vouchers" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER,
    "transaction_no" VARCHAR(80) NOT NULL,
    "temporary_transaction_no" VARCHAR(120),
    "document_date" DATE NOT NULL,
    "party_id" BIGINT,
    "party_code_snapshot" VARCHAR(80) NOT NULL,
    "party_name_snapshot" VARCHAR(255) NOT NULL,
    "payment_due_date" DATE,
    "reference_id" BIGINT,
    "reference_module" VARCHAR(80),
    "reference_no_snapshot" VARCHAR(120),
    "voucher_reference_no_snapshot" VARCHAR(120),
    "invoice_reference_no_snapshot" VARCHAR(120),
    "payment_method" VARCHAR(50) NOT NULL DEFAULT 'Cash',
    "credit_account_id" BIGINT,
    "project_id" BIGINT,
    "project_code_snapshot" VARCHAR(80),
    "project_name_snapshot" VARCHAR(255),
    "prepared_by" VARCHAR(255),
    "currency_code" VARCHAR(10) NOT NULL DEFAULT 'PHP',
    "exchange_rate" DECIMAL(18,6) NOT NULL DEFAULT 1.00,
    "amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "remarks" VARCHAR(500),
    "status" "CashVoucherStatus" NOT NULL DEFAULT 'DRAFT',
    "created_by_user_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by_user_id" INTEGER,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "approved_by_user_id" INTEGER,
    "approved_at" TIMESTAMP(3),
    "disapproved_by_user_id" INTEGER,
    "disapproved_at" TIMESTAMP(3),
    "cancelled_by_user_id" INTEGER,
    "cancelled_at" TIMESTAMP(3),
    "posted_by_user_id" INTEGER,
    "posted_at" TIMESTAMP(3),
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "cash_vouchers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_voucher_details" (
    "id" BIGSERIAL NOT NULL,
    "cv_id" BIGINT NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER,
    "line_number" INTEGER NOT NULL,
    "party_id" BIGINT,
    "party_code_snapshot" VARCHAR(80),
    "party_name_snapshot" VARCHAR(255),
    "disbursement_type_id" BIGINT,
    "disbursement_type_snapshot" VARCHAR(250),
    "account_id" BIGINT,
    "account_code_snapshot" VARCHAR(80) NOT NULL,
    "account_title_snapshot" VARCHAR(255) NOT NULL,
    "gross_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "net_of_vat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "vat_type_id" INTEGER,
    "vat_percent" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "vat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "atc_id" INTEGER,
    "atc_rate" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "atc_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "net_payable_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "debit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "credit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "responsibility_center_id" BIGINT,
    "responsibility_center_snapshot" VARCHAR(150),
    "reference_id" VARCHAR(120),
    "check_date" DATE,
    "check_no" VARCHAR(80),
    "check_status" VARCHAR(50),
    "particulars" VARCHAR(500),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cash_voucher_details_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_voucher_source_allocations" (
    "id" BIGSERIAL NOT NULL,
    "cash_voucher_detail_id" BIGINT NOT NULL,
    "accounts_payable_voucher_detail_id" BIGINT NOT NULL,
    "amount_applied" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "cash_voucher_source_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "disbursement_vouchers" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER,
    "transaction_no" VARCHAR(80) NOT NULL,
    "temporary_transaction_no" VARCHAR(120),
    "document_date" DATE NOT NULL,
    "party_id" BIGINT,
    "party_code_snapshot" VARCHAR(80) NOT NULL,
    "party_name_snapshot" VARCHAR(255) NOT NULL,
    "payment_due_date" DATE,
    "reference_id" BIGINT,
    "reference_module" VARCHAR(80),
    "reference_no_snapshot" VARCHAR(120),
    "voucher_reference_no_snapshot" VARCHAR(120),
    "invoice_reference_no_snapshot" VARCHAR(120),
    "payment_method" VARCHAR(50) NOT NULL,
    "payment_details" JSONB,
    "attachments" JSONB,
    "credit_account_id" BIGINT,
    "project_id" BIGINT,
    "project_code_snapshot" VARCHAR(80),
    "project_name_snapshot" VARCHAR(255),
    "prepared_by" VARCHAR(255),
    "currency_code" VARCHAR(10) NOT NULL DEFAULT 'PHP',
    "exchange_rate" DECIMAL(18,6) NOT NULL DEFAULT 1.00,
    "amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "remarks" VARCHAR(500),
    "status" "DisbursementVoucherStatus" NOT NULL DEFAULT 'DRAFT',
    "created_by_user_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by_user_id" INTEGER,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "approved_by_user_id" INTEGER,
    "approved_at" TIMESTAMP(3),
    "disapproved_by_user_id" INTEGER,
    "disapproved_at" TIMESTAMP(3),
    "cancelled_by_user_id" INTEGER,
    "cancelled_at" TIMESTAMP(3),
    "posted_by_user_id" INTEGER,
    "posted_at" TIMESTAMP(3),
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "disbursement_vouchers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "disbursement_voucher_details" (
    "id" BIGSERIAL NOT NULL,
    "dv_id" BIGINT NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER,
    "line_number" INTEGER NOT NULL,
    "party_id" BIGINT,
    "party_code_snapshot" VARCHAR(80),
    "party_name_snapshot" VARCHAR(255),
    "disbursement_type_id" BIGINT,
    "disbursement_type_snapshot" VARCHAR(250),
    "account_id" BIGINT,
    "account_code_snapshot" VARCHAR(80) NOT NULL,
    "account_title_snapshot" VARCHAR(255) NOT NULL,
    "gross_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "net_of_vat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "vat_type_id" INTEGER,
    "vat_percent" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "vat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "atc_id" INTEGER,
    "atc_rate" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "atc_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "net_payable_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "debit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "credit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "responsibility_center_id" BIGINT,
    "responsibility_center_snapshot" VARCHAR(150),
    "reference_id" VARCHAR(120),
    "check_date" DATE,
    "check_no" VARCHAR(80),
    "check_status" VARCHAR(50),
    "particulars" VARCHAR(500),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "disbursement_voucher_details_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "disbursement_voucher_source_allocations" (
    "id" BIGSERIAL NOT NULL,
    "disbursement_voucher_detail_id" BIGINT NOT NULL,
    "accounts_payable_voucher_detail_id" BIGINT NOT NULL,
    "amount_applied" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "disbursement_voucher_source_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_advances" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER,
    "transaction_no" VARCHAR(80) NOT NULL,
    "temporary_transaction_no" VARCHAR(120),
    "document_date" DATE NOT NULL,
    "due_date" DATE,
    "liquidation_due_date" DATE,
    "returned_for_correction_at" TIMESTAMP(3),
    "party_id" BIGINT,
    "party_code_snapshot" VARCHAR(80) NOT NULL,
    "party_name_snapshot" VARCHAR(255) NOT NULL,
    "disbursement_type_id" BIGINT,
    "disbursement_type_snapshot" VARCHAR(250),
    "disbursement_account_id" BIGINT,
    "account_code_snapshot" VARCHAR(80) NOT NULL,
    "account_title_snapshot" VARCHAR(255),
    "responsibility_center_id" BIGINT,
    "responsibility_center_code_snapshot" VARCHAR(80),
    "responsibility_center_snapshot" VARCHAR(150),
    "project_id" BIGINT,
    "project_code_snapshot" VARCHAR(80),
    "project_name_snapshot" VARCHAR(255),
    "currency_code" VARCHAR(10) NOT NULL DEFAULT 'PHP',
    "exchange_rate" DECIMAL(18,6) NOT NULL DEFAULT 1.00,
    "amount" DECIMAL(18,2) NOT NULL,
    "remarks" VARCHAR(500),
    "status" "CashAdvanceStatus" NOT NULL DEFAULT 'DRAFT',
    "created_by_user_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by_user_id" INTEGER,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "approved_by_user_id" INTEGER,
    "approved_at" TIMESTAMP(3),
    "disapproved_by_user_id" INTEGER,
    "disapproved_at" TIMESTAMP(3),
    "cancelled_by_user_id" INTEGER,
    "cancelled_at" TIMESTAMP(3),
    "posted_by_user_id" INTEGER,
    "posted_at" TIMESTAMP(3),
    "deleted_at" TIMESTAMP(3),
    "cancelled_release_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,

    CONSTRAINT "cash_advances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_advance_liquidation_batches" (
    "id" BIGSERIAL NOT NULL,
    "cash_advance_id" BIGINT NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "status" "CashAdvanceLiquidationStatus" NOT NULL DEFAULT 'DRAFT',
    "is_final" BOOLEAN NOT NULL DEFAULT false,
    "payable_account_id" BIGINT,
    "remarks" VARCHAR(500),
    "created_by_user_id" INTEGER,
    "approved_by_user_id" INTEGER,
    "posted_by_user_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "posted_at" TIMESTAMP(3),

    CONSTRAINT "cash_advance_liquidation_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_advance_liquidation_lines" (
    "id" BIGSERIAL NOT NULL,
    "batch_id" BIGINT NOT NULL,
    "line_number" INTEGER NOT NULL,
    "account_id" BIGINT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "entry_side" VARCHAR(6) NOT NULL DEFAULT 'DEBIT',
    "particulars" VARCHAR(500),
    "evidence_ref" VARCHAR(255),

    CONSTRAINT "cash_advance_liquidation_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_advance_settlement_documents" (
    "id" BIGSERIAL NOT NULL,
    "cash_advance_id" BIGINT NOT NULL,
    "company_id" INTEGER NOT NULL,
    "document_type" VARCHAR(2) NOT NULL,
    "document_id" BIGINT NOT NULL,
    "purpose" "CashAdvanceSettlementDocumentPurpose" NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cash_advance_settlement_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_advance_details" (
    "id" BIGSERIAL NOT NULL,
    "cash_advance_id" BIGINT NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER,
    "line_number" INTEGER NOT NULL,
    "party_id" BIGINT,
    "party_code_snapshot" VARCHAR(80) NOT NULL,
    "party_name_snapshot" VARCHAR(255) NOT NULL,
    "responsibility_center_id" BIGINT,
    "responsibility_center_code_snapshot" VARCHAR(80),
    "responsibility_center_snapshot" VARCHAR(150),
    "amount" DECIMAL(18,2) NOT NULL,
    "particulars" VARCHAR(500),
    "remarks" VARCHAR(500),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cash_advance_details_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "petty_cash_vouchers" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER,
    "transaction_no" VARCHAR(80) NOT NULL,
    "temporary_transaction_no" VARCHAR(120),
    "document_date" DATE NOT NULL,
    "party_id" BIGINT,
    "party_code_snapshot" VARCHAR(80) NOT NULL,
    "party_name_snapshot" VARCHAR(255) NOT NULL,
    "responsibility_center_id" BIGINT,
    "responsibility_center_code_snapshot" VARCHAR(80),
    "responsibility_center_snapshot" VARCHAR(150),
    "project_id" BIGINT,
    "project_code_snapshot" VARCHAR(80),
    "project_name_snapshot" VARCHAR(255),
    "currency_code" VARCHAR(10) NOT NULL DEFAULT 'PHP',
    "exchange_rate" DECIMAL(18,6) NOT NULL DEFAULT 1.00,
    "amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "remarks" VARCHAR(500),
    "status" "PettyCashVoucherStatus" NOT NULL DEFAULT 'DRAFT',
    "created_by_user_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by_user_id" INTEGER,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "approved_by_user_id" INTEGER,
    "approved_at" TIMESTAMP(3),
    "disapproved_by_user_id" INTEGER,
    "disapproved_at" TIMESTAMP(3),
    "cancelled_by_user_id" INTEGER,
    "cancelled_at" TIMESTAMP(3),
    "posted_by_user_id" INTEGER,
    "posted_at" TIMESTAMP(3),
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "petty_cash_vouchers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "petty_cash_voucher_details" (
    "id" BIGSERIAL NOT NULL,
    "pcv_id" BIGINT NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER,
    "line_number" INTEGER NOT NULL,
    "date" DATE,
    "party_id" BIGINT,
    "party_code_snapshot" VARCHAR(80),
    "party_name_snapshot" VARCHAR(255),
    "responsibility_center_id" BIGINT,
    "responsibility_center_code_snapshot" VARCHAR(80),
    "responsibility_center_snapshot" VARCHAR(150),
    "disbursement_type_id" BIGINT,
    "disbursement_type_snapshot" VARCHAR(250),
    "disbursement_account_id" BIGINT,
    "account_code_snapshot" VARCHAR(80),
    "account_title_snapshot" VARCHAR(250),
    "gross_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "vat_type_id" INTEGER,
    "vat_percent" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "vat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "net_of_vat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "atc_id" INTEGER,
    "atc_rate" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "atc_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "net_payable_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "particulars" VARCHAR(500),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "petty_cash_voucher_details_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "petty_cash_replenishments" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER,
    "transaction_no" VARCHAR(80) NOT NULL,
    "temporary_transaction_no" VARCHAR(120),
    "document_date" DATE NOT NULL,
    "party_id" BIGINT,
    "party_code_snapshot" VARCHAR(80) NOT NULL,
    "party_name_snapshot" VARCHAR(255) NOT NULL,
    "responsibility_center_id" BIGINT,
    "responsibility_center_code_snapshot" VARCHAR(80),
    "responsibility_center_snapshot" VARCHAR(150),
    "project_id" BIGINT,
    "project_code_snapshot" VARCHAR(80),
    "project_name_snapshot" VARCHAR(255),
    "currency_code" VARCHAR(10) NOT NULL DEFAULT 'PHP',
    "exchange_rate" DECIMAL(18,6) NOT NULL DEFAULT 1.00,
    "amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "remarks" VARCHAR(500),
    "status" "PettyCashReplenishmentStatus" NOT NULL DEFAULT 'DRAFT',
    "created_by_user_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by_user_id" INTEGER,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "approved_by_user_id" INTEGER,
    "approved_at" TIMESTAMP(3),
    "disapproved_by_user_id" INTEGER,
    "disapproved_at" TIMESTAMP(3),
    "cancelled_by_user_id" INTEGER,
    "cancelled_at" TIMESTAMP(3),
    "posted_by_user_id" INTEGER,
    "posted_at" TIMESTAMP(3),
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "petty_cash_replenishments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "petty_cash_replenishment_details" (
    "id" BIGSERIAL NOT NULL,
    "replenishment_id" BIGINT NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER,
    "line_number" INTEGER NOT NULL,
    "petty_cash_date" DATE,
    "petty_cash_no" VARCHAR(80),
    "petty_cash_voucher_id" BIGINT,
    "custodian_party_id" BIGINT,
    "custodian_code_snapshot" VARCHAR(80),
    "custodian_name_snapshot" VARCHAR(255),
    "supplier_party_id" BIGINT,
    "supplier_code_snapshot" VARCHAR(80),
    "supplier_name_snapshot" VARCHAR(255),
    "disbursement_type_id" BIGINT,
    "disbursement_type_snapshot" VARCHAR(250),
    "disbursement_account_id" BIGINT,
    "account_code_snapshot" VARCHAR(80),
    "account_title_snapshot" VARCHAR(250),
    "particulars" VARCHAR(500),
    "gross_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "vat_type_id" INTEGER,
    "vat_percent" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "vat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "net_of_vat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "atc_id" INTEGER,
    "atc_rate" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "atc_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "net_payable_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "responsibility_center_id" BIGINT,
    "responsibility_center_code_snapshot" VARCHAR(80),
    "responsibility_center_snapshot" VARCHAR(150),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "petty_cash_replenishment_details_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "petty_cash_count_sheets" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER,
    "sheet_no" VARCHAR(80) NOT NULL,
    "temporary_sheet_no" VARCHAR(120),
    "count_date" DATE NOT NULL,
    "count_time" VARCHAR(30) NOT NULL DEFAULT '12:00 PM',
    "fund_type" VARCHAR(20) NOT NULL DEFAULT 'PETTY_CASH',
    "petty_cash_fund_id" BIGINT,
    "petty_cash_fund_name" VARCHAR(150) NOT NULL DEFAULT '',
    "fund_code" VARCHAR(50) NOT NULL DEFAULT '',
    "custodian_name" VARCHAR(150) NOT NULL DEFAULT '',
    "counted_by" VARCHAR(150) NOT NULL DEFAULT '',
    "location" VARCHAR(150) NOT NULL DEFAULT '',
    "remarks" TEXT,
    "total_cash_on_hand" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_checks_on_hand" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_cash_and_checks" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_outstanding_pcvs" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "actual_petty_cash_on_hand" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "authorized_fund_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "over_short_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "status" VARCHAR(40) NOT NULL DEFAULT 'Draft',
    "prepared_by_name" VARCHAR(150),
    "prepared_by_title" VARCHAR(150),
    "prepared_at" TIMESTAMP(3),
    "witnessed_by_name" VARCHAR(150),
    "witnessed_by_title" VARCHAR(150),
    "witnessed_at" TIMESTAMP(3),
    "approved_by_name" VARCHAR(150),
    "approved_by_title" VARCHAR(150),
    "approved_at" TIMESTAMP(3),
    "created_by_user_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by_user_id" INTEGER,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "petty_cash_count_sheets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "petty_cash_count_denominations" (
    "id" BIGSERIAL NOT NULL,
    "count_sheet_id" BIGINT NOT NULL,
    "denomination" DECIMAL(12,2) NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 0,
    "amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "petty_cash_count_denominations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "petty_cash_count_checks" (
    "id" BIGSERIAL NOT NULL,
    "count_sheet_id" BIGINT NOT NULL,
    "bank_payee" VARCHAR(150) NOT NULL,
    "check_no" VARCHAR(50) NOT NULL,
    "check_date" DATE,
    "amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "petty_cash_count_checks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "petty_cash_count_vouchers" (
    "id" BIGSERIAL NOT NULL,
    "count_sheet_id" BIGINT NOT NULL,
    "pcv_id" BIGINT,
    "pcv_no" VARCHAR(80) NOT NULL,
    "pcv_date" DATE,
    "payee_particulars" TEXT,
    "amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "petty_cash_count_vouchers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "revolving_funds" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER,
    "transaction_no" VARCHAR(80) NOT NULL,
    "temporary_transaction_no" VARCHAR(120),
    "document_date" DATE NOT NULL,
    "party_id" BIGINT,
    "party_code_snapshot" VARCHAR(80) NOT NULL,
    "party_name_snapshot" VARCHAR(255) NOT NULL,
    "responsibility_center_id" BIGINT,
    "responsibility_center_code_snapshot" VARCHAR(80),
    "responsibility_center_snapshot" VARCHAR(150),
    "project_id" BIGINT,
    "project_code_snapshot" VARCHAR(80),
    "project_name_snapshot" VARCHAR(255),
    "currency_code" VARCHAR(10) NOT NULL DEFAULT 'PHP',
    "exchange_rate" DECIMAL(18,6) NOT NULL DEFAULT 1.00,
    "amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "remarks" VARCHAR(500),
    "status" "RevolvingFundStatus" NOT NULL DEFAULT 'DRAFT',
    "created_by_user_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by_user_id" INTEGER,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "approved_by_user_id" INTEGER,
    "approved_at" TIMESTAMP(3),
    "disapproved_by_user_id" INTEGER,
    "disapproved_at" TIMESTAMP(3),
    "cancelled_by_user_id" INTEGER,
    "cancelled_at" TIMESTAMP(3),
    "posted_by_user_id" INTEGER,
    "posted_at" TIMESTAMP(3),
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "revolving_funds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "revolving_fund_details" (
    "id" BIGSERIAL NOT NULL,
    "fund_id" BIGINT NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER,
    "line_number" INTEGER NOT NULL,
    "date" DATE,
    "party_id" BIGINT,
    "party_code_snapshot" VARCHAR(80),
    "party_name_snapshot" VARCHAR(255),
    "responsibility_center_id" BIGINT,
    "responsibility_center_code_snapshot" VARCHAR(80),
    "responsibility_center_snapshot" VARCHAR(150),
    "disbursement_type_id" BIGINT,
    "disbursement_type_snapshot" VARCHAR(250),
    "disbursement_account_id" BIGINT,
    "account_code_snapshot" VARCHAR(80),
    "account_title_snapshot" VARCHAR(250),
    "gross_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "vat_type_id" INTEGER,
    "vat_percent" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "vat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "net_of_vat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "atc_id" INTEGER,
    "atc_rate" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "atc_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "net_payable_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "particulars" VARCHAR(500),

    CONSTRAINT "revolving_fund_details_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "revolving_fund_replenishments" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER,
    "transaction_no" VARCHAR(80) NOT NULL,
    "temporary_transaction_no" VARCHAR(120),
    "document_date" DATE NOT NULL,
    "party_id" BIGINT,
    "party_code_snapshot" VARCHAR(80) NOT NULL,
    "party_name_snapshot" VARCHAR(255) NOT NULL,
    "responsibility_center_id" BIGINT,
    "responsibility_center_code_snapshot" VARCHAR(80),
    "responsibility_center_snapshot" VARCHAR(150),
    "project_id" BIGINT,
    "project_code_snapshot" VARCHAR(80),
    "project_name_snapshot" VARCHAR(255),
    "currency_code" VARCHAR(10) NOT NULL DEFAULT 'PHP',
    "exchange_rate" DECIMAL(18,6) NOT NULL DEFAULT 1.00,
    "amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "remarks" VARCHAR(500),
    "status" "RevolvingFundReplenishmentStatus" NOT NULL DEFAULT 'DRAFT',
    "created_by_user_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by_user_id" INTEGER,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "approved_by_user_id" INTEGER,
    "approved_at" TIMESTAMP(3),
    "disapproved_by_user_id" INTEGER,
    "disapproved_at" TIMESTAMP(3),
    "cancelled_by_user_id" INTEGER,
    "cancelled_at" TIMESTAMP(3),
    "posted_by_user_id" INTEGER,
    "posted_at" TIMESTAMP(3),
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "revolving_fund_replenishments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "revolving_fund_replenishment_details" (
    "id" BIGSERIAL NOT NULL,
    "replenishment_id" BIGINT NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER,
    "line_number" INTEGER NOT NULL,
    "revolving_fund_date" DATE,
    "revolving_fund_no" VARCHAR(80),
    "revolving_fund_id" BIGINT,
    "custodian_party_id" BIGINT,
    "custodian_code_snapshot" VARCHAR(80),
    "custodian_name_snapshot" VARCHAR(255),
    "supplier_party_id" BIGINT,
    "supplier_code_snapshot" VARCHAR(80),
    "supplier_name_snapshot" VARCHAR(255),
    "disbursement_type_id" BIGINT,
    "disbursement_type_snapshot" VARCHAR(250),
    "disbursement_account_id" BIGINT,
    "account_code_snapshot" VARCHAR(80),
    "account_title_snapshot" VARCHAR(250),
    "responsibility_center_id" BIGINT,
    "responsibility_center_code_snapshot" VARCHAR(80),
    "responsibility_center_snapshot" VARCHAR(150),
    "gross_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "vat_type_id" INTEGER,
    "vat_percent" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "vat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "net_of_vat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "atc_id" INTEGER,
    "atc_rate" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "atc_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "net_payable_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "particulars" VARCHAR(500),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "revolving_fund_replenishment_details_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "requests_for_payment" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER,
    "transaction_no" VARCHAR(80) NOT NULL,
    "temporary_transaction_no" VARCHAR(120),
    "document_date" DATE NOT NULL,
    "date_needed" DATE NOT NULL,
    "party_id" BIGINT,
    "party_code_snapshot" VARCHAR(80) NOT NULL,
    "party_name_snapshot" VARCHAR(255) NOT NULL,
    "party_tin_snapshot" VARCHAR(80),
    "party_address_snapshot" VARCHAR(500),
    "term_id" BIGINT,
    "term_name_snapshot" VARCHAR(255),
    "payment_type_id" BIGINT,
    "payment_type_name_snapshot" VARCHAR(255),
    "bank_id" BIGINT,
    "bank_account_no_snapshot" VARCHAR(80),
    "bank_name_snapshot" VARCHAR(255),
    "responsibility_center_id" BIGINT,
    "responsibility_center_code_snapshot" VARCHAR(80),
    "responsibility_center_snapshot" VARCHAR(150),
    "project_id" BIGINT,
    "project_code_snapshot" VARCHAR(80),
    "project_name_snapshot" VARCHAR(255),
    "currency_code" VARCHAR(10) NOT NULL DEFAULT 'PHP',
    "exchange_rate" DECIMAL(18,6) NOT NULL DEFAULT 1.00,
    "amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "remarks" VARCHAR(500),
    "status" "RequestForPaymentStatus" NOT NULL DEFAULT 'DRAFT',
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "approved_by_user_id" INTEGER,
    "approved_at" TIMESTAMP(3),
    "disapproved_by_user_id" INTEGER,
    "disapproved_at" TIMESTAMP(3),
    "cancelled_by_user_id" INTEGER,
    "cancelled_at" TIMESTAMP(3),
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "requests_for_payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "request_for_payment_details" (
    "id" BIGSERIAL NOT NULL,
    "request_for_payment_id" BIGINT NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER,
    "line_number" INTEGER NOT NULL,
    "date" DATE,
    "ref_type" VARCHAR(40),
    "ref_number" VARCHAR(120),
    "particulars" VARCHAR(500),
    "responsibility_center_id" BIGINT,
    "responsibility_center_code_snapshot" VARCHAR(80),
    "responsibility_center_snapshot" VARCHAR(150),
    "amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "remarks" VARCHAR(500),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "request_for_payment_details_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing_invoices" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "party_id" BIGINT,
    "term_id" BIGINT,
    "receivable_account_id" BIGINT,
    "transaction_no" VARCHAR(80) NOT NULL,
    "document_date" DATE NOT NULL,
    "due_date" DATE NOT NULL,
    "invoice_no" VARCHAR(120),
    "reference_no" VARCHAR(120),
    "party_code_snapshot" VARCHAR(80) NOT NULL,
    "party_name_snapshot" VARCHAR(255) NOT NULL,
    "bill_to_name_snapshot" VARCHAR(255),
    "address_snapshot" VARCHAR(500),
    "contact_person_snapshot" VARCHAR(255),
    "contact_no_snapshot" VARCHAR(40),
    "business_style" VARCHAR(120),
    "project_code" VARCHAR(80),
    "project_name" VARCHAR(255),
    "project_ref" VARCHAR(120),
    "sales_associate" VARCHAR(150),
    "team_assigned" VARCHAR(150),
    "currency_code" VARCHAR(10) NOT NULL,
    "exchange_rate" DECIMAL(18,6) NOT NULL,
    "net_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "vat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "wvat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "ewt_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "discount_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "gross_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "remarks" VARCHAR(500),
    "attachments" JSONB NOT NULL DEFAULT '[]',
    "status" "BillingInvoiceStatus" NOT NULL DEFAULT 'DRAFT',
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "approved_by_user_id" INTEGER,
    "approved_at" TIMESTAMP(3),
    "disapproved_by_user_id" INTEGER,
    "disapproved_at" TIMESTAMP(3),
    "cancelled_by_user_id" INTEGER,
    "cancelled_at" TIMESTAMP(3),
    "posted_by_user_id" INTEGER,
    "posted_at" TIMESTAMP(3),
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "billing_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing_invoice_details" (
    "id" BIGSERIAL NOT NULL,
    "billing_invoice_id" BIGINT NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "line_number" INTEGER NOT NULL,
    "description" VARCHAR(250) NOT NULL,
    "particulars" VARCHAR(500),
    "quantity" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "net_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "vat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "wvat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "ewt_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "discount_percent" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "discount_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "gross_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "vat_type" VARCHAR(80),
    "vatable" BOOLEAN NOT NULL DEFAULT false,
    "vat_inclusive" BOOLEAN NOT NULL DEFAULT false,
    "with_wvat" BOOLEAN NOT NULL DEFAULT false,
    "wvat_type" VARCHAR(80),
    "with_ewt" BOOLEAN NOT NULL DEFAULT false,
    "ewt_type" VARCHAR(80),
    "responsibility_center_id" BIGINT,
    "responsibility_center_snapshot" VARCHAR(150),

    CONSTRAINT "billing_invoice_details_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billings" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "party_id" BIGINT,
    "term_id" BIGINT,
    "receivable_account_id" BIGINT,
    "transaction_no" VARCHAR(80) NOT NULL,
    "temporary_id" VARCHAR(100),
    "document_date" DATE NOT NULL,
    "due_date" DATE NOT NULL,
    "invoice_no" VARCHAR(120),
    "reference_no" VARCHAR(120),
    "party_code_snapshot" VARCHAR(80) NOT NULL,
    "party_name_snapshot" VARCHAR(255) NOT NULL,
    "bill_to_name_snapshot" VARCHAR(255),
    "address_snapshot" VARCHAR(500),
    "contact_person_snapshot" VARCHAR(255),
    "contact_no_snapshot" VARCHAR(40),
    "responsibility_center_id" BIGINT,
    "responsibility_center_snapshot" VARCHAR(150),
    "business_style" VARCHAR(120),
    "project_code" VARCHAR(80),
    "project_name" VARCHAR(255),
    "project_ref" VARCHAR(120),
    "sales_associate" VARCHAR(150),
    "team_assigned" VARCHAR(150),
    "currency_code" VARCHAR(10) NOT NULL,
    "exchange_rate" DECIMAL(18,6) NOT NULL,
    "net_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "vat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "wvat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "ewt_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "discount_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "gross_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "remarks" VARCHAR(500),
    "attachments" JSONB NOT NULL DEFAULT '[]',
    "status" "BillingStatus" NOT NULL DEFAULT 'DRAFT',
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "approved_by_user_id" INTEGER,
    "approved_at" TIMESTAMP(3),
    "disapproved_by_user_id" INTEGER,
    "disapproved_at" TIMESTAMP(3),
    "cancelled_by_user_id" INTEGER,
    "cancelled_at" TIMESTAMP(3),
    "posted_by_user_id" INTEGER,
    "posted_at" TIMESTAMP(3),
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "billings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing_details" (
    "id" BIGSERIAL NOT NULL,
    "billing_id" BIGINT NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "line_number" INTEGER NOT NULL,
    "description" VARCHAR(250) NOT NULL,
    "particulars" VARCHAR(500),
    "quantity" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "net_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "vat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "wvat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "ewt_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "discount_percent" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "discount_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "gross_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "vat_type" VARCHAR(80),
    "vatable" BOOLEAN NOT NULL DEFAULT false,
    "vat_inclusive" BOOLEAN NOT NULL DEFAULT false,
    "with_wvat" BOOLEAN NOT NULL DEFAULT false,
    "wvat_type" VARCHAR(80),
    "with_ewt" BOOLEAN NOT NULL DEFAULT false,
    "ewt_type" VARCHAR(80),
    "responsibility_center_id" BIGINT,
    "responsibility_center_snapshot" VARCHAR(150),

    CONSTRAINT "billing_details_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing_statements" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "party_id" BIGINT,
    "term_id" BIGINT,
    "receivable_account_id" BIGINT,
    "transaction_no" VARCHAR(80) NOT NULL,
    "document_date" DATE NOT NULL,
    "due_date" DATE NOT NULL,
    "invoice_no" VARCHAR(120),
    "reference_no" VARCHAR(120),
    "party_code_snapshot" VARCHAR(80) NOT NULL,
    "party_name_snapshot" VARCHAR(255) NOT NULL,
    "bill_to_name_snapshot" VARCHAR(255),
    "address_snapshot" VARCHAR(500),
    "contact_person_snapshot" VARCHAR(255),
    "contact_no_snapshot" VARCHAR(40),
    "business_style" VARCHAR(120),
    "project_code" VARCHAR(80),
    "project_name" VARCHAR(255),
    "project_ref" VARCHAR(120),
    "sales_associate" VARCHAR(150),
    "team_assigned" VARCHAR(150),
    "currency_code" VARCHAR(10) NOT NULL,
    "exchange_rate" DECIMAL(18,6) NOT NULL,
    "net_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "vat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "wvat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "ewt_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "discount_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "gross_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "remarks" VARCHAR(500),
    "attachments" JSONB NOT NULL DEFAULT '[]',
    "status" "BillingStatementStatus" NOT NULL DEFAULT 'DRAFT',
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "approved_by_user_id" INTEGER,
    "approved_at" TIMESTAMP(3),
    "disapproved_by_user_id" INTEGER,
    "disapproved_at" TIMESTAMP(3),
    "cancelled_by_user_id" INTEGER,
    "cancelled_at" TIMESTAMP(3),
    "posted_by_user_id" INTEGER,
    "posted_at" TIMESTAMP(3),
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "billing_statements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing_statement_details" (
    "id" BIGSERIAL NOT NULL,
    "billing_statement_id" BIGINT NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "line_number" INTEGER NOT NULL,
    "description" VARCHAR(250) NOT NULL,
    "particulars" VARCHAR(500),
    "quantity" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "net_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "vat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "wvat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "ewt_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "discount_percent" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "discount_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "gross_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "vat_type" VARCHAR(80),
    "vatable" BOOLEAN NOT NULL DEFAULT false,
    "vat_inclusive" BOOLEAN NOT NULL DEFAULT false,
    "with_wvat" BOOLEAN NOT NULL DEFAULT false,
    "wvat_type" VARCHAR(80),
    "with_ewt" BOOLEAN NOT NULL DEFAULT false,
    "ewt_type" VARCHAR(80),
    "responsibility_center_id" BIGINT,
    "responsibility_center_snapshot" VARCHAR(150),

    CONSTRAINT "billing_statement_details_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "journal_vouchers" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "transaction_no" VARCHAR(80) NOT NULL,
    "document_date" DATE NOT NULL,
    "remarks" VARCHAR(500),
    "source_details" JSONB NOT NULL DEFAULT '[]',
    "currency_code" VARCHAR(10) NOT NULL,
    "exchange_rate" DECIMAL(18,6) NOT NULL,
    "status" "JournalVoucherStatus" NOT NULL DEFAULT 'DRAFT',
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "submitted_by_user_id" INTEGER,
    "submitted_at" TIMESTAMP(3),
    "posted_by_user_id" INTEGER,
    "posted_at" TIMESTAMP(3),
    "disapproved_by_user_id" INTEGER,
    "disapproved_at" TIMESTAMP(3),
    "cancelled_by_user_id" INTEGER,
    "cancelled_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "journal_vouchers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "journal_entry_header" (
    "id" BIGSERIAL NOT NULL,
    "jeno" BIGINT NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "reference_type" VARCHAR(20) NOT NULL,
    "reference_id" BIGINT NOT NULL,
    "reference_no" VARCHAR(120),
    "transaction_date" TIMESTAMP(3) NOT NULL,
    "currency_code" VARCHAR(10) NOT NULL,
    "exchange_rate" DECIMAL(18,6) NOT NULL DEFAULT 1,
    "remarks" VARCHAR(500),
    "total_debit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_credit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "status" VARCHAR(20) NOT NULL DEFAULT 'Draft',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "journal_entry_header_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "journal_entry_detail" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "jeno" BIGINT NOT NULL,
    "line_number" INTEGER NOT NULL,
    "account_id" BIGINT,
    "account_code_snapshot" VARCHAR(20) NOT NULL,
    "account_title_snapshot" VARCHAR(250) NOT NULL,
    "particulars" VARCHAR(500),
    "debit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "credit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "vat_type" VARCHAR(80),
    "atc_code" VARCHAR(80),
    "party_code_snapshot" VARCHAR(80),
    "party_name_snapshot" VARCHAR(255),
    "responsibility_center_id" BIGINT,
    "responsibility_center_snapshot" VARCHAR(150),
    "ref_no" VARCHAR(120),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "journal_entry_detail_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "item_attributes" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "code" VARCHAR(30) NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "usage" "ItemAttributeUsage" NOT NULL DEFAULT 'ITEM_DETAIL',
    "required_on_item" BOOLEAN NOT NULL DEFAULT false,
    "affects_stock" BOOLEAN NOT NULL DEFAULT false,
    "status" "ItemAttributeStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3),

    CONSTRAINT "item_attributes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "item_attribute_values" (
    "id" BIGSERIAL NOT NULL,
    "attribute_id" BIGINT NOT NULL,
    "label" VARCHAR(150) NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_used" BOOLEAN NOT NULL DEFAULT false,
    "status" "ItemAttributeValueStatus" NOT NULL DEFAULT 'ACTIVE',
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3),

    CONSTRAINT "item_attribute_values_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "item_categories" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "parent_id" BIGINT,
    "code" VARCHAR(30) NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "description" VARCHAR(500),
    "accounting_setup_mode" "ItemCategoryAccountingSetupMode" NOT NULL DEFAULT 'AUTO_CREATE',
    "inventory_account_id" BIGINT,
    "sales_account_id" BIGINT,
    "cost_of_sales_account_id" BIGINT,
    "expense_account_id" BIGINT,
    "requires_inventory_account" BOOLEAN NOT NULL DEFAULT true,
    "requires_sales_account" BOOLEAN NOT NULL DEFAULT true,
    "requires_cost_of_sales_account" BOOLEAN NOT NULL DEFAULT true,
    "requires_expense_account" BOOLEAN NOT NULL DEFAULT true,
    "behaviors" TEXT[] DEFAULT ARRAY['Finished Goods']::TEXT[],
    "allow_sub_category" BOOLEAN NOT NULL DEFAULT true,
    "parent_inactive_source_ids" JSONB,
    "status_before_parent_inactive" "ItemCategoryStatus",
    "status" "ItemCategoryStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3),

    CONSTRAINT "item_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "warehouses" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "code" VARCHAR(80) NOT NULL,
    "name" VARCHAR(180) NOT NULL,
    "manager_name" VARCHAR(180),
    "status" "WarehouseStatus" NOT NULL DEFAULT 'ACTIVE',
    "branch_availability_mode" "WarehouseBranchAvailabilityMode" NOT NULL DEFAULT 'SPECIFIC',
    "address" VARCHAR(500),
    "contact_no" VARCHAR(40),
    "description" VARCHAR(500),
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3),

    CONSTRAINT "warehouses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "warehouse_branches" (
    "id" BIGSERIAL NOT NULL,
    "warehouse_id" BIGINT NOT NULL,
    "unit_id" INTEGER NOT NULL,

    CONSTRAINT "warehouse_branches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "warehouse_access" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "warehouse_id" BIGINT NOT NULL,
    "user_id" INTEGER NOT NULL,
    "access_level" "WarehouseAccessLevel" NOT NULL DEFAULT 'VIEWER',
    "permissions" "WarehouseAccessPermission"[],
    "status" "WarehouseAccessStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3),

    CONSTRAINT "warehouse_access_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "unit_of_measurements" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "symbol" VARCHAR(30) NOT NULL,
    "quantity_mode" "UnitOfMeasurementQuantityMode" NOT NULL,
    "status" "UnitOfMeasurementStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3),

    CONSTRAINT "unit_of_measurements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "item_basic_info" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "item_code" VARCHAR(50) NOT NULL,
    "sku_code" VARCHAR(100),
    "item_name" VARCHAR(150) NOT NULL,
    "barcode" VARCHAR(100),
    "category_id" BIGINT NOT NULL,
    "unit_of_measurement_id" BIGINT NOT NULL,
    "brand" VARCHAR(150),
    "model" VARCHAR(150),
    "external_reference_code" VARCHAR(100),
    "responsibility_center_id" BIGINT,
    "description" VARCHAR(500),
    "tags" JSONB NOT NULL DEFAULT '[]',
    "status" "ItemBasicInfoStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3),
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "item_basic_info_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "item_pricing" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "item_id" BIGINT NOT NULL,
    "cost" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "selling_price" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "suggested_price" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "tax_treatment" VARCHAR(100),
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3),
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "item_pricing_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approver_setups" (
    "id" UUID NOT NULL,
    "company_id" INTEGER NOT NULL,
    "approver_condition" TEXT NOT NULL,
    "level_name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'Active',
    "level" INTEGER,
    "module_scope" TEXT NOT NULL,
    "valid_until" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "approver_setups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approver_setup_users" (
    "approver_setup_id" UUID NOT NULL,
    "user_id" INTEGER NOT NULL,
    "sequence" INTEGER NOT NULL DEFAULT 1,
    "module_scope" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "approver_setup_users_pkey" PRIMARY KEY ("approver_setup_id","user_id")
);

-- CreateTable
CREATE TABLE "approval_rules" (
    "id" UUID NOT NULL,
    "company_id" INTEGER NOT NULL,
    "approver_setup_id" UUID NOT NULL,
    "rule_type" TEXT NOT NULL,
    "route_name" TEXT NOT NULL,
    "amount_rule" TEXT NOT NULL,
    "amount" TEXT NOT NULL DEFAULT '',
    "module_scope" TEXT NOT NULL,
    "module_name" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'Active',
    "description" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "approval_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_transactions" (
    "id" UUID NOT NULL,
    "company_id" INTEGER NOT NULL,
    "module_scope" TEXT NOT NULL,
    "reference_no" TEXT NOT NULL,
    "rule_id" UUID NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'For Approval',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "approval_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_transaction_approvers" (
    "transaction_id" UUID NOT NULL,
    "user_id" INTEGER NOT NULL,
    "sequence" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'Pending',
    "approved_at" TIMESTAMP(3),
    "remarks" VARCHAR(500),

    CONSTRAINT "approval_transaction_approvers_pkey" PRIMARY KEY ("transaction_id","user_id")
);

-- CreateTable
CREATE TABLE "module_fields" (
    "id" SERIAL NOT NULL,
    "module_id" INTEGER NOT NULL,
    "field_key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "source_path" TEXT,
    "field_type" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_visible" BOOLEAN NOT NULL DEFAULT true,
    "is_required" BOOLEAN NOT NULL DEFAULT false,
    "default_visible" BOOLEAN NOT NULL DEFAULT true,
    "default_required" BOOLEAN NOT NULL DEFAULT false,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "module_fields_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "taxes" (
    "id" SERIAL NOT NULL,
    "source_key" VARCHAR(40) NOT NULL,
    "transaction_type" VARCHAR(40) NOT NULL,
    "tax_type" VARCHAR(40) NOT NULL,
    "tax_code" VARCHAR(40) NOT NULL,
    "tax_description" TEXT NOT NULL,
    "tax_rate" DECIMAL(8,4) NOT NULL,
    "tax_exempt" BOOLEAN NOT NULL DEFAULT false,
    "tax_alias" VARCHAR(40),
    "atc" VARCHAR(40),
    "official_atc_code" VARCHAR(40),
    "nature_of_income" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "status" "TaxStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3),

    CONSTRAINT "taxes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "form_signatory_setups" (
    "id" SERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "unit_id" INTEGER NOT NULL,
    "module_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3),

    CONSTRAINT "form_signatory_setups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "form_signatory_rows" (
    "id" SERIAL NOT NULL,
    "setup_id" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "position" TEXT,
    "signature_name" TEXT,
    "signature_image" TEXT,
    "signature_valid_until" TIMESTAMP(3),
    "is_this_temporary" BOOLEAN,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3),

    CONSTRAINT "form_signatory_rows_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transaction_number_sequences" (
    "id" SERIAL NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "module_id" INTEGER NOT NULL,
    "input_mode" "TransactionNumberInputMode" NOT NULL DEFAULT 'AUTO',
    "prefix" TEXT NOT NULL,
    "suffix" TEXT NOT NULL DEFAULT '',
    "padding" INTEGER NOT NULL DEFAULT 6,
    "starting_number" INTEGER NOT NULL DEFAULT 1,
    "current_number" INTEGER NOT NULL DEFAULT 1,
    "temporary_current_number" INTEGER NOT NULL DEFAULT 1,
    "status" "TransactionNumberStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "transaction_number_sequences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chart_accounts" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "parent_account_id" BIGINT,
    "account_code" VARCHAR(20) NOT NULL,
    "account_title" VARCHAR(250) NOT NULL,
    "account_level" "ChartAccountLevel" NOT NULL,
    "account_type" "ChartAccountType",
    "account_nature" "AccountNature",
    "account_group" JSONB,
    "statement_section" VARCHAR(250),
    "report_alias" VARCHAR(250),
    "description" VARCHAR(500),
    "is_posting_account" BOOLEAN NOT NULL DEFAULT false,
    "with_subsidiary" BOOLEAN NOT NULL DEFAULT false,
    "contra_account" BOOLEAN NOT NULL DEFAULT false,
    "show_total" BOOLEAN NOT NULL DEFAULT false,
    "order_no" INTEGER,
    "status" "ChartAccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "currency_code" VARCHAR(10),
    "who_created" VARCHAR(50),
    "who_modified" VARCHAR(50),
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3),

    CONSTRAINT "chart_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "company_account_mappings" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "module_code" VARCHAR(20) NOT NULL,
    "account_role" VARCHAR(100) NOT NULL,
    "chart_account_id" BIGINT NOT NULL,
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3),

    CONSTRAINT "company_account_mappings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "default_accounts" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "type" "DefaultAccountTemplateType" NOT NULL,
    "name" VARCHAR(250) NOT NULL,
    "description" VARCHAR(500),
    "status" "ChartAccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "account_setup_mode" "ServiceAccountSetupMode" NOT NULL DEFAULT 'AUTO',
    "expense_coa_id" BIGINT,
    "revenue_coa_id" BIGINT,
    "asset_coa_id" BIGINT,
    "accumulated_depreciation_coa_id" BIGINT,
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3),
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "default_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bank_accounts" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "coa_id" BIGINT NOT NULL,
    "bank_name" VARCHAR(100) NOT NULL,
    "branch" VARCHAR(100),
    "account_number" VARCHAR(100) NOT NULL,
    "account_name" VARCHAR(250) NOT NULL,
    "account_type" "BankAccountType",
    "series_start" VARCHAR(50),
    "series_end" VARCHAR(50),
    "series_digits" INTEGER,
    "currency_code" VARCHAR(10),
    "currency_exchange_rate" DECIMAL(18,2),
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "status" "ChartAccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3),

    CONSTRAINT "bank_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "services_maintenance" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "revenue_coa_id" BIGINT NOT NULL,
    "service_name" VARCHAR(150) NOT NULL,
    "service_type" "ServiceMaintenanceType" NOT NULL DEFAULT 'SALES',
    "description" VARCHAR(500),
    "account_setup_mode" "ServiceAccountSetupMode" NOT NULL DEFAULT 'AUTO',
    "is_generated_revenue_account" BOOLEAN NOT NULL DEFAULT true,
    "status" "ChartAccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3),
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "services_maintenance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "terms" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "term_type" "TermType" NOT NULL DEFAULT 'CREDIT',
    "description" VARCHAR(500),
    "date_mode" "TermDateMode" NOT NULL,
    "period" INTEGER NOT NULL,
    "downpayment" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "downpayment_type" VARCHAR(20) NOT NULL DEFAULT 'PERCENTAGE',
    "status" "TermStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3),

    CONSTRAINT "terms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_maintenance" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "project_code" VARCHAR(80),
    "project_name" VARCHAR(150) NOT NULL,
    "project_budget" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "address" VARCHAR(500),
    "project_description" VARCHAR(500),
    "status" "ProjectMaintenanceStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3),

    CONSTRAINT "project_maintenance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_types" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "description" VARCHAR(500),
    "classification" "PaymentTypeClassification" NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "status" "PaymentTypeStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3),

    CONSTRAINT "payment_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "discounts" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "chart_account_id" BIGINT NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "description" VARCHAR(500),
    "type" "DiscountType" NOT NULL,
    "value_type" "DiscountValueType" NOT NULL,
    "value" DECIMAL(18,4) NOT NULL,
    "status" "DiscountStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3),

    CONSTRAINT "discounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "responsibility_centers" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "type_id" BIGINT NOT NULL,
    "code" VARCHAR(50) NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "category" "ResponsibilityCenterCategory" NOT NULL,
    "financial_type" "ResponsibilityCenterFinancialType" NOT NULL,
    "manager" VARCHAR(150),
    "parent_id" BIGINT,
    "status" "ResponsibilityCenterStatus" NOT NULL DEFAULT 'ACTIVE',
    "description" VARCHAR(500),
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3),

    CONSTRAINT "responsibility_centers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "responsibility_center_classifications" (
    "id" BIGSERIAL NOT NULL,
    "code" VARCHAR(10) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "tracking_behavior" "ResponsibilityCenterTrackingBehavior" NOT NULL,
    "is_system" BOOLEAN NOT NULL DEFAULT true,
    "status" "ResponsibilityCenterStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3),

    CONSTRAINT "responsibility_center_classifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "responsibility_center_types" (
    "id" BIGSERIAL NOT NULL,
    "classification_id" BIGINT NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "code_prefix" VARCHAR(20) NOT NULL,
    "description" VARCHAR(500),
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_required" BOOLEAN NOT NULL DEFAULT false,
    "status" "ResponsibilityCenterStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3),

    CONSTRAINT "responsibility_center_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "parties" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "is_company_party" BOOLEAN NOT NULL DEFAULT false,
    "user_id" INTEGER,
    "term_id" BIGINT,
    "party_entity_type_id" BIGINT,
    "default_responsibility_center_id" BIGINT,
    "default_payment_type_id" BIGINT,
    "default_bank_account_id" BIGINT,
    "party_code_no" VARCHAR(80) NOT NULL,
    "classification" "PartyClassification" NOT NULL,
    "party_types" "PartyType"[],
    "status" "PartyStatus" NOT NULL DEFAULT 'ACTIVE',
    "party_name" VARCHAR(255),
    "trade_name" VARCHAR(255),
    "first_name" VARCHAR(120),
    "middle_name" VARCHAR(120),
    "last_name" VARCHAR(120),
    "suffix_name" VARCHAR(40),
    "honorific" VARCHAR(80),
    "gender" VARCHAR(40),
    "civil_status" VARCHAR(40),
    "nationality" VARCHAR(80),
    "member_registration_date" TIMESTAMP(3),
    "default_receivable_account_id" BIGINT,
    "customer_advance_account_id" BIGINT,
    "default_payable_account_id" BIGINT,
    "vendor_advance_account_id" BIGINT,
    "purchase_type" JSONB NOT NULL DEFAULT '[]',
    "employee_advance_account_id" BIGINT,
    "employee_advance_disbursement_type_id" BIGINT,
    "employee_payable_account_id" BIGINT,
    "cash_advance_limit" DECIMAL(18,2),
    "tin" VARCHAR(20),
    "atc_code" VARCHAR(40),
    "default_purchase_input_vat_tax_source_key" VARCHAR(40),
    "default_purchase_ewt_tax_source_key" VARCHAR(40),
    "default_purchase_fwt_tax_source_key" VARCHAR(40),
    "default_purchase_wvat_tax_source_key" VARCHAR(40),
    "default_sales_output_vat_tax_source_key" VARCHAR(40),
    "default_sales_cwt_tax_source_key" VARCHAR(40),
    "default_sales_wvat_tax_source_key" VARCHAR(40),
    "contact_person" VARCHAR(255),
    "email" VARCHAR(255),
    "contact_no" VARCHAR(40),
    "landline" VARCHAR(40),
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3),

    CONSTRAINT "parties_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "party_entity_types" (
    "id" BIGSERIAL NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "description" VARCHAR(500),
    "classification" "PartyClassification" NOT NULL,
    "is_government" BOOLEAN NOT NULL DEFAULT false,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "status" "PartyStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3),

    CONSTRAINT "party_entity_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "party_addresses" (
    "id" BIGSERIAL NOT NULL,
    "party_id" BIGINT NOT NULL,
    "address_name" VARCHAR(120) NOT NULL,
    "address_line_1" VARCHAR(255) NOT NULL,
    "address_line_2" VARCHAR(255) NOT NULL,
    "barangay" VARCHAR(120),
    "barangay_code" VARCHAR(30),
    "city_municipality" VARCHAR(120),
    "city_municipality_code" VARCHAR(30),
    "province" VARCHAR(120),
    "province_code" VARCHAR(30),
    "region" VARCHAR(120),
    "region_code" VARCHAR(30),
    "is_billing" BOOLEAN NOT NULL DEFAULT false,
    "is_building" BOOLEAN NOT NULL DEFAULT false,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "is_delivery" BOOLEAN NOT NULL DEFAULT false,
    "is_foreign" BOOLEAN NOT NULL DEFAULT false,
    "is_home" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "party_addresses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tax_posting_rules" (
    "id" BIGSERIAL NOT NULL,
    "tax_id" INTEGER NOT NULL,
    "transaction_scope" "TaxTransactionScope" NOT NULL,
    "posting_event" "TaxPostingEvent" NOT NULL DEFAULT 'RECOGNITION',
    "account_role" VARCHAR(100) NOT NULL,
    "entry_side" "TaxEntrySide" NOT NULL,
    "amount_source" "TaxAmountSource" NOT NULL DEFAULT 'TAX_AMOUNT',
    "priority" INTEGER NOT NULL DEFAULT 100,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3),

    CONSTRAINT "tax_posting_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "credit_debit_maintenance" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "seed_key" VARCHAR(80),
    "memo_kind" "CreditDebitMemoKind" NOT NULL,
    "memo_type" VARCHAR(150) NOT NULL,
    "normalized_name" VARCHAR(150) NOT NULL,
    "purpose" VARCHAR(500) NOT NULL,
    "default_account" VARCHAR(250) NOT NULL,
    "status" "CreditDebitMemoStatus" NOT NULL DEFAULT 'Active',
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "credit_debit_maintenance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customized_report_layouts" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "module_code" VARCHAR(40) NOT NULL,
    "layout" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "customized_report_layouts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ocr_module_configs" (
    "id" UUID NOT NULL,
    "company_id" INTEGER NOT NULL,
    "module_code" VARCHAR(30) NOT NULL,
    "module_name" VARCHAR(120) NOT NULL,
    "document_type" VARCHAR(150) NOT NULL,
    "category" VARCHAR(80) NOT NULL,
    "ocr_enabled" BOOLEAN NOT NULL DEFAULT true,
    "review_policy" VARCHAR(60) NOT NULL DEFAULT 'Always Require Review',
    "default_confidence_threshold" INTEGER NOT NULL DEFAULT 85,
    "extract_line_items" BOOLEAN NOT NULL DEFAULT true,
    "status" VARCHAR(30) NOT NULL DEFAULT 'Active',
    "field_rules" JSONB NOT NULL,
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ocr_module_configs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_request" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "party_id" BIGINT NOT NULL,
    "project_id" BIGINT,
    "purchase_type" VARCHAR(20) NOT NULL,
    "trans_no" VARCHAR(80) NOT NULL,
    "temporary_id" VARCHAR(100),
    "pr_date" DATE NOT NULL,
    "party_code_snapshot" VARCHAR(80) NOT NULL,
    "party_name_snapshot" VARCHAR(255) NOT NULL,
    "vendor_address" VARCHAR(500),
    "delivery_address" VARCHAR(500),
    "delivery_location" VARCHAR(255),
    "partial_delivery" BOOLEAN NOT NULL DEFAULT false,
    "vat_inclusive" BOOLEAN NOT NULL DEFAULT false,
    "project_code_snapshot" VARCHAR(80),
    "project_name_snapshot" VARCHAR(255),
    "currency_code" VARCHAR(10) NOT NULL DEFAULT 'PHP',
    "exchange_rate" DECIMAL(18,6) NOT NULL DEFAULT 1,
    "for_department" VARCHAR(150),
    "bom_no" VARCHAR(80),
    "remarks" VARCHAR(500),
    "status" "PurchaseRequestStatus" NOT NULL DEFAULT 'DRAFT',
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "posted_by_user_id" INTEGER,
    "posted_at" TIMESTAMP(3),
    "disapproved_by_user_id" INTEGER,
    "disapproved_at" TIMESTAMP(3),
    "cancelled_by_user_id" INTEGER,
    "cancelled_at" TIMESTAMP(3),
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3),

    CONSTRAINT "purchase_request_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_request_entries" (
    "id" BIGSERIAL NOT NULL,
    "purchase_request_id" BIGINT NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "responsibility_center_id" BIGINT,
    "service_maintenance_id" BIGINT,
    "item_id" VARCHAR(100),
    "line_no" INTEGER NOT NULL,
    "item_code" VARCHAR(80),
    "barcode" VARCHAR(80),
    "description" VARCHAR(255) NOT NULL,
    "uom" VARCHAR(40),
    "qty" DECIMAL(18,6) NOT NULL,
    "lot_no" VARCHAR(80),
    "cost" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "vat_inclusive" BOOLEAN NOT NULL DEFAULT false,
    "responsibility_center_name" VARCHAR(150),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3),

    CONSTRAINT "purchase_request_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_order" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "party_id" BIGINT NOT NULL,
    "project_id" BIGINT,
    "term_id" BIGINT,
    "purchase_request_id" BIGINT,
    "purchase_type" JSONB NOT NULL DEFAULT '[]',
    "vat_inclusive" BOOLEAN NOT NULL DEFAULT true,
    "trans_no" VARCHAR(80) NOT NULL,
    "temporary_id" VARCHAR(100),
    "po_date" DATE NOT NULL,
    "date_needed" DATE,
    "party_code_snapshot" VARCHAR(80) NOT NULL,
    "party_name_snapshot" VARCHAR(255) NOT NULL,
    "address_snapshot" VARCHAR(500),
    "delivery_address" VARCHAR(500),
    "delivery_location" VARCHAR(255),
    "partial_delivery" BOOLEAN NOT NULL DEFAULT false,
    "email_snapshot" VARCHAR(255),
    "contact_no_snapshot" VARCHAR(80),
    "contact_person_snapshot" VARCHAR(255),
    "project_code_snapshot" VARCHAR(80),
    "project_name_snapshot" VARCHAR(255),
    "term_name_snapshot" VARCHAR(150),
    "payment_schedules" JSONB,
    "currency_code" VARCHAR(10) NOT NULL DEFAULT 'PHP',
    "exchange_rate" DECIMAL(18,6) NOT NULL DEFAULT 1,
    "remarks" VARCHAR(500),
    "status" "PurchaseOrderStatus" NOT NULL DEFAULT 'DRAFT',
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "posted_by_user_id" INTEGER,
    "posted_at" TIMESTAMP(3),
    "disapproved_by_user_id" INTEGER,
    "disapproved_at" TIMESTAMP(3),
    "cancelled_by_user_id" INTEGER,
    "cancelled_at" TIMESTAMP(3),
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3),

    CONSTRAINT "purchase_order_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_order_entries" (
    "id" BIGSERIAL NOT NULL,
    "purchase_order_id" BIGINT NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "purchase_request_entry_id" BIGINT,
    "responsibility_center_id" BIGINT,
    "service_maintenance_id" BIGINT,
    "item_id" VARCHAR(100),
    "line_no" INTEGER NOT NULL,
    "item_code" VARCHAR(80),
    "barcode" VARCHAR(80),
    "description" VARCHAR(255) NOT NULL,
    "color" VARCHAR(80),
    "brand" VARCHAR(80),
    "size" VARCHAR(80),
    "model" VARCHAR(80),
    "uom" VARCHAR(40),
    "lot_no" VARCHAR(80),
    "pr_qty" DECIMAL(18,6) NOT NULL DEFAULT 0,
    "po_qty" DECIMAL(18,6) NOT NULL,
    "price" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "gross_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "discount_rate" DECIMAL(9,4) NOT NULL DEFAULT 0,
    "discount_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "gross_after_discount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "vat_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "vatable" BOOLEAN NOT NULL DEFAULT false,
    "vat_inclusive" BOOLEAN NOT NULL DEFAULT false,
    "atc_code" VARCHAR(50),
    "ewt" VARCHAR(50),
    "net_of_vat_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "net_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "pr_no_snapshot" VARCHAR(80),
    "canvass_no_snapshot" VARCHAR(80),
    "responsibility_center_name" VARCHAR(150),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3),

    CONSTRAINT "purchase_order_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounts_payable_vouchers" (
    "apv_id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "party_id" BIGINT,
    "term_id" BIGINT,
    "credit_account_id" BIGINT NOT NULL,
    "responsibility_center_id" BIGINT,
    "transaction_no" VARCHAR(80) NOT NULL,
    "temporary_id" VARCHAR(100),
    "document_date" DATE NOT NULL,
    "supplier_invoice_no" VARCHAR(120),
    "supplier_invoice_date" DATE,
    "due_date" DATE NOT NULL,
    "payment_schedules" JSONB,
    "reference_no" VARCHAR(120),
    "party_code_snapshot" VARCHAR(80) NOT NULL,
    "party_name_snapshot" VARCHAR(255) NOT NULL,
    "address_snapshot" VARCHAR(500),
    "contact_person_snapshot" VARCHAR(255),
    "contact_no_snapshot" VARCHAR(40),
    "responsibility_center_snapshot" VARCHAR(150),
    "project_code" VARCHAR(80),
    "project_name" VARCHAR(255),
    "currency_code" VARCHAR(10) NOT NULL,
    "exchange_rate" DECIMAL(18,6) NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "payable_type" "AccountsPayableVoucherPayableType" NOT NULL,
    "remarks" VARCHAR(500),
    "status" "AccountsPayableVoucherStatus" NOT NULL DEFAULT 'DRAFT',
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "approved_by_user_id" INTEGER,
    "approved_at" TIMESTAMP(3),
    "disapproved_by_user_id" INTEGER,
    "disapproved_at" TIMESTAMP(3),
    "cancelled_by_user_id" INTEGER,
    "cancelled_at" TIMESTAMP(3),
    "closed_by_user_id" INTEGER,
    "closed_at" TIMESTAMP(3),
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "accounts_payable_vouchers_pkey" PRIMARY KEY ("apv_id")
);

-- CreateTable
CREATE TABLE "accounts_payable_voucher_details" (
    "id" BIGSERIAL NOT NULL,
    "apv_id" BIGINT NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "party_id" BIGINT,
    "line_number" INTEGER NOT NULL,
    "expense_account_id" BIGINT NOT NULL,
    "expense_account_code_snapshot" VARCHAR(20) NOT NULL,
    "expense_type_snapshot" VARCHAR(250) NOT NULL,
    "currency_code" VARCHAR(10) NOT NULL,
    "exchange_rate" DECIMAL(18,6) NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "net_amount" DECIMAL(18,2) NOT NULL,
    "vat" VARCHAR(80),
    "vat_percent" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "vat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "ewt" VARCHAR(80),
    "ewt_percent" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "ewt_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_amount_due" DECIMAL(18,2) NOT NULL,
    "party_code_snapshot" VARCHAR(80),
    "party_name_snapshot" VARCHAR(255),
    "particulars" VARCHAR(500),
    "responsibility_center_id" BIGINT,
    "responsibility_center_snapshot" VARCHAR(150),
    "reference_no" VARCHAR(120),

    CONSTRAINT "accounts_payable_voucher_details_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "advances_to_suppliers" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER,
    "transaction_no" VARCHAR(80) NOT NULL,
    "temporary_transaction_no" VARCHAR(120),
    "document_date" DATE NOT NULL,
    "party_id" BIGINT,
    "party_code_snapshot" VARCHAR(80) NOT NULL,
    "party_name_snapshot" VARCHAR(255) NOT NULL,
    "disbursement_type_id" BIGINT,
    "disbursement_type_snapshot" VARCHAR(250),
    "disbursement_account_id" BIGINT,
    "account_code_snapshot" VARCHAR(80),
    "account_title_snapshot" VARCHAR(250),
    "responsibility_center_id" BIGINT,
    "responsibility_center_code_snapshot" VARCHAR(80),
    "responsibility_center_snapshot" VARCHAR(255),
    "project_id" BIGINT,
    "project_code_snapshot" VARCHAR(80),
    "project_name_snapshot" VARCHAR(255),
    "currency_code" VARCHAR(10) NOT NULL DEFAULT 'PHP',
    "exchange_rate" DECIMAL(18,6) NOT NULL DEFAULT 1.00,
    "po_reference" VARCHAR(120) NOT NULL,
    "total_po_amount" DECIMAL(18,2) NOT NULL,
    "advance_payment_type" "AdvanceToSupplierPaymentType" NOT NULL DEFAULT 'PERCENTAGE',
    "advance_payment_percentage" DECIMAL(9,4) NOT NULL DEFAULT 0.00,
    "amount" DECIMAL(18,2) NOT NULL,
    "remarks" VARCHAR(500),
    "status" "AdvanceToSupplierStatus" NOT NULL DEFAULT 'DRAFT',
    "created_by_user_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by_user_id" INTEGER,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "approved_by_user_id" INTEGER,
    "approved_at" TIMESTAMP(3),
    "disapproved_by_user_id" INTEGER,
    "disapproved_at" TIMESTAMP(3),
    "cancelled_by_user_id" INTEGER,
    "cancelled_at" TIMESTAMP(3),
    "posted_by_user_id" INTEGER,
    "posted_at" TIMESTAMP(3),
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "advances_to_suppliers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "item_suppliers" (
    "id" BIGSERIAL NOT NULL,
    "item_id" BIGINT NOT NULL,
    "supplier_id" BIGINT NOT NULL,
    "supplier_code" VARCHAR(100) NOT NULL DEFAULT '',
    "lead_time" VARCHAR(50) NOT NULL DEFAULT '',
    "cost" DECIMAL(14,2) NOT NULL,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "item_suppliers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "credit_memos" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "party_id" BIGINT,
    "responsibility_center_id" BIGINT,
    "project_id" BIGINT,
    "transaction_no" VARCHAR(80) NOT NULL,
    "document_date" DATE NOT NULL,
    "party_code_snapshot" VARCHAR(80) NOT NULL,
    "party_name_snapshot" VARCHAR(255) NOT NULL,
    "rc_code_snapshot" VARCHAR(50),
    "rc_name_snapshot" VARCHAR(150),
    "credit_memo_type" VARCHAR(150) NOT NULL,
    "currency_code" VARCHAR(10) NOT NULL,
    "exchange_rate" DECIMAL(18,6) NOT NULL,
    "total_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "remarks" VARCHAR(500),
    "status" "CreditMemoStatus" NOT NULL DEFAULT 'DRAFT',
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "submitted_by_user_id" INTEGER,
    "submitted_at" TIMESTAMP(3),
    "posted_by_user_id" INTEGER,
    "posted_at" TIMESTAMP(3),
    "disapproved_by_user_id" INTEGER,
    "disapproved_at" TIMESTAMP(3),
    "cancelled_by_user_id" INTEGER,
    "cancelled_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "credit_memos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "debit_memos" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "party_id" BIGINT,
    "responsibility_center_id" BIGINT,
    "project_id" BIGINT,
    "transaction_no" VARCHAR(80) NOT NULL,
    "document_date" DATE NOT NULL,
    "party_code_snapshot" VARCHAR(80) NOT NULL,
    "party_name_snapshot" VARCHAR(255) NOT NULL,
    "rc_code_snapshot" VARCHAR(50),
    "rc_name_snapshot" VARCHAR(150),
    "debit_memo_type" VARCHAR(150) NOT NULL,
    "currency_code" VARCHAR(10) NOT NULL,
    "exchange_rate" DECIMAL(18,6) NOT NULL,
    "total_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "remarks" VARCHAR(500),
    "status" "DebitMemoStatus" NOT NULL DEFAULT 'DRAFT',
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "submitted_by_user_id" INTEGER,
    "submitted_at" TIMESTAMP(3),
    "posted_by_user_id" INTEGER,
    "posted_at" TIMESTAMP(3),
    "disapproved_by_user_id" INTEGER,
    "disapproved_at" TIMESTAMP(3),
    "cancelled_by_user_id" INTEGER,
    "cancelled_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "debit_memos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_invoices" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "party_id" BIGINT,
    "term_id" BIGINT,
    "receivable_account_id" BIGINT,
    "transaction_no" VARCHAR(80) NOT NULL,
    "document_date" DATE NOT NULL,
    "due_date" DATE NOT NULL,
    "invoice_no" VARCHAR(120),
    "reference_no" VARCHAR(120),
    "party_code_snapshot" VARCHAR(80) NOT NULL,
    "party_name_snapshot" VARCHAR(255) NOT NULL,
    "bill_to_name_snapshot" VARCHAR(255),
    "address_snapshot" VARCHAR(500),
    "contact_person_snapshot" VARCHAR(255),
    "contact_no_snapshot" VARCHAR(40),
    "business_style" VARCHAR(120),
    "project_code" VARCHAR(80),
    "project_name" VARCHAR(255),
    "project_ref" VARCHAR(120),
    "sales_associate" VARCHAR(150),
    "team_assigned" VARCHAR(150),
    "currency_code" VARCHAR(10) NOT NULL,
    "exchange_rate" DECIMAL(18,6) NOT NULL,
    "net_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "vat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "wvat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "ewt_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "discount_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "gross_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "remarks" VARCHAR(500),
    "attachments" JSONB NOT NULL DEFAULT '[]',
    "status" "ServiceInvoiceStatus" NOT NULL DEFAULT 'DRAFT',
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "approved_by_user_id" INTEGER,
    "approved_at" TIMESTAMP(3),
    "disapproved_by_user_id" INTEGER,
    "disapproved_at" TIMESTAMP(3),
    "cancelled_by_user_id" INTEGER,
    "cancelled_at" TIMESTAMP(3),
    "posted_by_user_id" INTEGER,
    "posted_at" TIMESTAMP(3),
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "service_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_invoice_details" (
    "id" BIGSERIAL NOT NULL,
    "service_invoice_id" BIGINT NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "line_number" INTEGER NOT NULL,
    "description" VARCHAR(250) NOT NULL,
    "particulars" VARCHAR(500),
    "quantity" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "net_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "vat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "wvat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "ewt_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "discount_percent" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "discount_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "gross_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "vat_type" VARCHAR(80),
    "vatable" BOOLEAN NOT NULL DEFAULT false,
    "vat_inclusive" BOOLEAN NOT NULL DEFAULT false,
    "with_wvat" BOOLEAN NOT NULL DEFAULT false,
    "wvat_type" VARCHAR(80),
    "with_ewt" BOOLEAN NOT NULL DEFAULT false,
    "ewt_type" VARCHAR(80),
    "responsibility_center_id" BIGINT,
    "responsibility_center_snapshot" VARCHAR(150),

    CONSTRAINT "service_invoice_details_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "official_receipts" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "party_id" BIGINT,
    "payment_id" BIGINT,
    "receivable_account_id" BIGINT,
    "transaction_no" VARCHAR(80) NOT NULL,
    "document_date" DATE NOT NULL,
    "due_date" DATE NOT NULL,
    "receipt_no" VARCHAR(120),
    "reference_no" VARCHAR(120),
    "party_code_snapshot" VARCHAR(80) NOT NULL,
    "party_name_snapshot" VARCHAR(255) NOT NULL,
    "bill_to_name_snapshot" VARCHAR(255),
    "currency_code" VARCHAR(10) NOT NULL,
    "exchange_rate" DECIMAL(18,6) NOT NULL,
    "net_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "vat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "wvat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "ewt_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "discount_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "gross_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "remarks" VARCHAR(500),
    "status" "OfficialReceiptStatus" NOT NULL DEFAULT 'DRAFT',
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "approved_by_user_id" INTEGER,
    "approved_at" TIMESTAMP(3),
    "disapproved_by_user_id" INTEGER,
    "disapproved_at" TIMESTAMP(3),
    "cancelled_by_user_id" INTEGER,
    "cancelled_at" TIMESTAMP(3),
    "posted_by_user_id" INTEGER,
    "posted_at" TIMESTAMP(3),
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "official_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "official_receipt_details" (
    "id" BIGSERIAL NOT NULL,
    "official_receipt_id" BIGINT NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "line_number" INTEGER NOT NULL,
    "description" VARCHAR(250) NOT NULL,
    "party_code_snapshot" VARCHAR(80),
    "party_name_snapshot" VARCHAR(255),
    "particulars" VARCHAR(500),
    "reference_no" VARCHAR(120),
    "responsibility_center_id" BIGINT,
    "responsibility_center_snapshot" VARCHAR(150),
    "vat_type" VARCHAR(80),
    "vat_percent" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "cwt_code" VARCHAR(80),
    "cwt_percent" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "net_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "vat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "wvat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "ewt_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "discount_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "gross_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_received" DECIMAL(18,2) NOT NULL DEFAULT 0,

    CONSTRAINT "official_receipt_details_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "collection_receipts" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "party_id" BIGINT,
    "payment_id" BIGINT,
    "receivable_account_id" BIGINT,
    "transaction_no" VARCHAR(80) NOT NULL,
    "temporary_id" VARCHAR(100),
    "document_date" DATE NOT NULL,
    "due_date" DATE NOT NULL,
    "receipt_no" VARCHAR(120),
    "reference_no" VARCHAR(120),
    "party_code_snapshot" VARCHAR(80) NOT NULL,
    "party_name_snapshot" VARCHAR(255) NOT NULL,
    "bill_to_name_snapshot" VARCHAR(255),
    "currency_code" VARCHAR(10) NOT NULL,
    "exchange_rate" DECIMAL(18,6) NOT NULL,
    "net_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "vat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "wvat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "ewt_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "discount_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "gross_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "remarks" VARCHAR(500),
    "status" "CollectionReceiptStatus" NOT NULL DEFAULT 'DRAFT',
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "approved_by_user_id" INTEGER,
    "approved_at" TIMESTAMP(3),
    "disapproved_by_user_id" INTEGER,
    "disapproved_at" TIMESTAMP(3),
    "cancelled_by_user_id" INTEGER,
    "cancelled_at" TIMESTAMP(3),
    "posted_by_user_id" INTEGER,
    "posted_at" TIMESTAMP(3),
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "collection_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "collection_receipt_details" (
    "id" BIGSERIAL NOT NULL,
    "collection_receipt_id" BIGINT NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "line_number" INTEGER NOT NULL,
    "description" VARCHAR(250) NOT NULL,
    "party_code_snapshot" VARCHAR(80),
    "party_name_snapshot" VARCHAR(255),
    "particulars" VARCHAR(500),
    "reference_no" VARCHAR(120),
    "responsibility_center_id" BIGINT,
    "responsibility_center_snapshot" VARCHAR(150),
    "vat_type" VARCHAR(80),
    "vat_percent" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "cwt_code" VARCHAR(80),
    "cwt_percent" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "net_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "vat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "ewt_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "gross_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_received" DECIMAL(18,2) NOT NULL DEFAULT 0,

    CONSTRAINT "collection_receipt_details_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "acknowledgement_receipts" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "party_id" BIGINT,
    "payment_id" BIGINT,
    "receivable_account_id" BIGINT,
    "transaction_no" VARCHAR(80) NOT NULL,
    "document_date" DATE NOT NULL,
    "due_date" DATE NOT NULL,
    "receipt_no" VARCHAR(120),
    "reference_no" VARCHAR(120),
    "party_code_snapshot" VARCHAR(80) NOT NULL,
    "party_name_snapshot" VARCHAR(255) NOT NULL,
    "bill_to_name_snapshot" VARCHAR(255),
    "currency_code" VARCHAR(10) NOT NULL,
    "exchange_rate" DECIMAL(18,6) NOT NULL,
    "net_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "vat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "wvat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "ewt_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "discount_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "gross_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "remarks" VARCHAR(500),
    "status" "AcknowledgementReceiptStatus" NOT NULL DEFAULT 'DRAFT',
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "approved_by_user_id" INTEGER,
    "approved_at" TIMESTAMP(3),
    "disapproved_by_user_id" INTEGER,
    "disapproved_at" TIMESTAMP(3),
    "cancelled_by_user_id" INTEGER,
    "cancelled_at" TIMESTAMP(3),
    "posted_by_user_id" INTEGER,
    "posted_at" TIMESTAMP(3),
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "acknowledgement_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "acknowledgement_receipt_details" (
    "id" BIGSERIAL NOT NULL,
    "acknowledgement_receipt_id" BIGINT NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "line_number" INTEGER NOT NULL,
    "description" VARCHAR(250) NOT NULL,
    "party_code_snapshot" VARCHAR(80),
    "party_name_snapshot" VARCHAR(255),
    "particulars" VARCHAR(500),
    "reference_no" VARCHAR(120),
    "responsibility_center_id" BIGINT,
    "responsibility_center_snapshot" VARCHAR(150),
    "vat_type" VARCHAR(80),
    "vat_percent" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "cwt_code" VARCHAR(80),
    "cwt_percent" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "net_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "vat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "ewt_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "gross_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_received" DECIMAL(18,2) NOT NULL DEFAULT 0,

    CONSTRAINT "acknowledgement_receipt_details_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "provisional_receipts" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "party_id" BIGINT,
    "payment_id" BIGINT,
    "receivable_account_id" BIGINT,
    "transaction_no" VARCHAR(80) NOT NULL,
    "document_date" DATE NOT NULL,
    "due_date" DATE NOT NULL,
    "receipt_no" VARCHAR(120),
    "reference_no" VARCHAR(120),
    "party_code_snapshot" VARCHAR(80) NOT NULL,
    "party_name_snapshot" VARCHAR(255) NOT NULL,
    "bill_to_name_snapshot" VARCHAR(255),
    "currency_code" VARCHAR(10) NOT NULL,
    "exchange_rate" DECIMAL(18,6) NOT NULL,
    "net_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "vat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "wvat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "ewt_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "discount_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "gross_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "remarks" VARCHAR(500),
    "status" "ProvisionalReceiptStatus" NOT NULL DEFAULT 'DRAFT',
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "approved_by_user_id" INTEGER,
    "approved_at" TIMESTAMP(3),
    "disapproved_by_user_id" INTEGER,
    "disapproved_at" TIMESTAMP(3),
    "cancelled_by_user_id" INTEGER,
    "cancelled_at" TIMESTAMP(3),
    "posted_by_user_id" INTEGER,
    "posted_at" TIMESTAMP(3),
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "provisional_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "provisional_receipt_details" (
    "id" BIGSERIAL NOT NULL,
    "provisional_receipt_id" BIGINT NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "line_number" INTEGER NOT NULL,
    "description" VARCHAR(250) NOT NULL,
    "party_code_snapshot" VARCHAR(80),
    "party_name_snapshot" VARCHAR(255),
    "particulars" VARCHAR(500),
    "reference_no" VARCHAR(120),
    "responsibility_center_id" BIGINT,
    "responsibility_center_snapshot" VARCHAR(150),
    "vat_type" VARCHAR(80),
    "vat_percent" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "cwt_code" VARCHAR(80),
    "cwt_percent" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "net_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "vat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "ewt_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "gross_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_received" DECIMAL(18,2) NOT NULL DEFAULT 0,

    CONSTRAINT "provisional_receipt_details_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_invoices" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "transaction_no" VARCHAR(80) NOT NULL,
    "customer_name" VARCHAR(255) NOT NULL,
    "party_id" BIGINT,
    "party_address_id" BIGINT,
    "contact_person_snapshot" VARCHAR(255),
    "contact_no_snapshot" VARCHAR(40),
    "address_snapshot" VARCHAR(500),
    "project_id" BIGINT,
    "term_id" BIGINT,
    "responsibility_center_id" BIGINT,
    "currency_code" VARCHAR(10) NOT NULL DEFAULT 'PHP',
    "exchange_rate" DECIMAL(18,6) NOT NULL DEFAULT 1.00,
    "sales_personnel" VARCHAR(255),
    "remarks" VARCHAR(500),
    "invoice_date" DATE NOT NULL,
    "due_date" DATE NOT NULL,
    "gross_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "status" VARCHAR(40) NOT NULL DEFAULT 'Draft',
    "form_values" JSONB NOT NULL,
    "attachments" JSONB NOT NULL DEFAULT '[]',
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "sales_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_invoice_delivery_receipts" (
    "sales_invoice_id" BIGINT NOT NULL,
    "delivery_receipt_id" BIGINT NOT NULL,

    CONSTRAINT "sales_invoice_delivery_receipts_pkey" PRIMARY KEY ("sales_invoice_id","delivery_receipt_id")
);

-- CreateTable
CREATE TABLE "sales_quotations" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "transaction_no" VARCHAR(80) NOT NULL,
    "temporary_id" VARCHAR(100),
    "customer_name" VARCHAR(255) NOT NULL,
    "quotation_date" DATE NOT NULL,
    "gross_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "status" VARCHAR(40) NOT NULL DEFAULT 'Open',
    "form_values" JSONB NOT NULL,
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "sales_quotations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_quotation_entries" (
    "id" BIGSERIAL NOT NULL,
    "sales_quotation_id" BIGINT NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "line_no" INTEGER NOT NULL,
    "item_id" VARCHAR(100),
    "item_code" VARCHAR(80),
    "barcode" VARCHAR(80),
    "item_name" VARCHAR(255) NOT NULL DEFAULT '',
    "item_category" VARCHAR(150),
    "quantity" DECIMAL(18,6) NOT NULL DEFAULT 0,
    "uom" VARCHAR(40),
    "item_price" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "gross_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "discount_maintenance_id" BIGINT,
    "discount_value_type" VARCHAR(20) NOT NULL DEFAULT 'PERCENTAGE',
    "discount_rate" DECIMAL(9,4) NOT NULL DEFAULT 0,
    "discount_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "gross_after_discount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "vatable" BOOLEAN NOT NULL DEFAULT false,
    "vat_inclusive" BOOLEAN NOT NULL DEFAULT false,
    "vat_type" VARCHAR(80),
    "vat_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "ewt_rate" DECIMAL(9,4) NOT NULL DEFAULT 0,
    "ewt_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "net_of_vat_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "net_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "responsibility_center" VARCHAR(150),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sales_quotation_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_orders" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "transaction_no" VARCHAR(80) NOT NULL,
    "temporary_id" VARCHAR(100),
    "customer_name" VARCHAR(255) NOT NULL,
    "order_date" DATE NOT NULL,
    "gross_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "status" VARCHAR(40) NOT NULL DEFAULT 'Open',
    "form_values" JSONB NOT NULL,
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "sales_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_order_entries" (
    "id" BIGSERIAL NOT NULL,
    "sales_order_id" BIGINT NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "line_no" INTEGER NOT NULL,
    "item_id" VARCHAR(100),
    "item_code" VARCHAR(80),
    "barcode" VARCHAR(80),
    "item_name" VARCHAR(255) NOT NULL DEFAULT '',
    "item_category" VARCHAR(150),
    "quantity" DECIMAL(18,6) NOT NULL DEFAULT 0,
    "uom" VARCHAR(40),
    "item_price" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "gross_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "discount_maintenance_id" BIGINT,
    "discount_value_type" VARCHAR(20) NOT NULL DEFAULT 'PERCENTAGE',
    "discount_rate" DECIMAL(9,4) NOT NULL DEFAULT 0,
    "discount_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "gross_after_discount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "vatable" BOOLEAN NOT NULL DEFAULT false,
    "vat_inclusive" BOOLEAN NOT NULL DEFAULT false,
    "vat_type" VARCHAR(80),
    "vat_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "ewt_rate" DECIMAL(9,4) NOT NULL DEFAULT 0,
    "ewt_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "net_of_vat_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "net_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "responsibility_center" VARCHAR(150),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sales_order_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "delivery_receipts" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "transaction_no" VARCHAR(80) NOT NULL,
    "temporary_id" VARCHAR(100),
    "party_id" BIGINT,
    "party_address_id" BIGINT,
    "party_code_snapshot" VARCHAR(80),
    "customer_name" VARCHAR(255) NOT NULL,
    "contact_person_snapshot" VARCHAR(255),
    "contact_no_snapshot" VARCHAR(40),
    "address_snapshot" VARCHAR(500),
    "project_id" BIGINT,
    "project_code_snapshot" VARCHAR(80),
    "project_name_snapshot" VARCHAR(255),
    "currency_code" VARCHAR(10) NOT NULL DEFAULT 'PHP',
    "exchange_rate" DECIMAL(18,6) NOT NULL DEFAULT 1.00,
    "remarks" VARCHAR(500),
    "document_date" DATE NOT NULL,
    "delivery_date" DATE NOT NULL,
    "sales_order_id" BIGINT,
    "sales_order_no_snapshot" VARCHAR(80),
    "sales_order_date_snapshot" DATE,
    "pl_no" VARCHAR(120),
    "warehouse_id" BIGINT,
    "warehouse_name_snapshot" VARCHAR(180),
    "term_id" BIGINT,
    "terms_snapshot" VARCHAR(150),
    "due_date" DATE,
    "driver_name" VARCHAR(255),
    "plate_no" VARCHAR(80),
    "responsibility_center_id" BIGINT,
    "responsibility_center_code_snapshot" VARCHAR(50),
    "responsibility_center_snapshot" VARCHAR(150),
    "total_quantity" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "status" VARCHAR(40) NOT NULL DEFAULT 'Draft',
    "form_values" JSONB NOT NULL,
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "delivery_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "cash_vouchers_company_status_idx" ON "cash_vouchers"("company_id", "status");

-- CreateIndex
CREATE INDEX "cash_vouchers_company_document_date_idx" ON "cash_vouchers"("company_id", "document_date");

-- CreateIndex
CREATE INDEX "cash_vouchers_company_temporary_transaction_no_idx" ON "cash_vouchers"("company_id", "temporary_transaction_no");

-- CreateIndex
CREATE INDEX "cash_vouchers_party_id_idx" ON "cash_vouchers"("party_id");

-- CreateIndex
CREATE INDEX "cash_vouchers_project_id_idx" ON "cash_vouchers"("project_id");

-- CreateIndex
CREATE INDEX "cash_vouchers_reference_module_id_idx" ON "cash_vouchers"("reference_module", "reference_id");

-- CreateIndex
CREATE UNIQUE INDEX "cash_vouchers_company_transaction_no_key" ON "cash_vouchers"("company_id", "transaction_no");

-- CreateIndex
CREATE INDEX "cash_voucher_details_vat_type_id_idx" ON "cash_voucher_details"("vat_type_id");

-- CreateIndex
CREATE INDEX "cash_voucher_details_atc_id_idx" ON "cash_voucher_details"("atc_id");

-- CreateIndex
CREATE INDEX "cash_voucher_details_company_idx" ON "cash_voucher_details"("company_id");

-- CreateIndex
CREATE INDEX "cash_voucher_details_party_id_idx" ON "cash_voucher_details"("party_id");

-- CreateIndex
CREATE INDEX "cash_voucher_details_account_id_idx" ON "cash_voucher_details"("account_id");

-- CreateIndex
CREATE INDEX "cash_voucher_details_disbursement_type_id_idx" ON "cash_voucher_details"("disbursement_type_id");

-- CreateIndex
CREATE UNIQUE INDEX "cash_voucher_details_voucher_line_key" ON "cash_voucher_details"("cv_id", "line_number");

-- CreateIndex
CREATE INDEX "cash_voucher_source_allocations_source_detail_idx" ON "cash_voucher_source_allocations"("accounts_payable_voucher_detail_id");

-- CreateIndex
CREATE UNIQUE INDEX "cash_voucher_source_allocations_detail_source_key" ON "cash_voucher_source_allocations"("cash_voucher_detail_id", "accounts_payable_voucher_detail_id");

-- CreateIndex
CREATE INDEX "disbursement_vouchers_company_status_idx" ON "disbursement_vouchers"("company_id", "status");

-- CreateIndex
CREATE INDEX "disbursement_vouchers_company_document_date_idx" ON "disbursement_vouchers"("company_id", "document_date");

-- CreateIndex
CREATE INDEX "disbursement_vouchers_company_temporary_transaction_no_idx" ON "disbursement_vouchers"("company_id", "temporary_transaction_no");

-- CreateIndex
CREATE INDEX "disbursement_vouchers_party_id_idx" ON "disbursement_vouchers"("party_id");

-- CreateIndex
CREATE INDEX "disbursement_vouchers_project_id_idx" ON "disbursement_vouchers"("project_id");

-- CreateIndex
CREATE INDEX "disbursement_vouchers_reference_module_id_idx" ON "disbursement_vouchers"("reference_module", "reference_id");

-- CreateIndex
CREATE UNIQUE INDEX "disbursement_vouchers_company_transaction_no_key" ON "disbursement_vouchers"("company_id", "transaction_no");

-- CreateIndex
CREATE INDEX "disbursement_voucher_details_vat_type_id_idx" ON "disbursement_voucher_details"("vat_type_id");

-- CreateIndex
CREATE INDEX "disbursement_voucher_details_atc_id_idx" ON "disbursement_voucher_details"("atc_id");

-- CreateIndex
CREATE INDEX "disbursement_voucher_details_company_idx" ON "disbursement_voucher_details"("company_id");

-- CreateIndex
CREATE INDEX "disbursement_voucher_details_party_id_idx" ON "disbursement_voucher_details"("party_id");

-- CreateIndex
CREATE INDEX "disbursement_voucher_details_account_id_idx" ON "disbursement_voucher_details"("account_id");

-- CreateIndex
CREATE INDEX "disbursement_voucher_details_disbursement_type_id_idx" ON "disbursement_voucher_details"("disbursement_type_id");

-- CreateIndex
CREATE UNIQUE INDEX "disbursement_voucher_details_voucher_line_key" ON "disbursement_voucher_details"("dv_id", "line_number");

-- CreateIndex
CREATE INDEX "disbursement_voucher_source_allocations_source_detail_idx" ON "disbursement_voucher_source_allocations"("accounts_payable_voucher_detail_id");

-- CreateIndex
CREATE UNIQUE INDEX "disbursement_voucher_source_allocations_detail_source_key" ON "disbursement_voucher_source_allocations"("disbursement_voucher_detail_id", "accounts_payable_voucher_detail_id");

-- CreateIndex
CREATE INDEX "cash_advances_branch_unit_id_idx" ON "cash_advances"("branch_unit_id");

-- CreateIndex
CREATE INDEX "cash_advances_disbursement_type_id_idx" ON "cash_advances"("disbursement_type_id");

-- CreateIndex
CREATE INDEX "cash_advances_disbursement_account_id_idx" ON "cash_advances"("disbursement_account_id");

-- CreateIndex
CREATE INDEX "cash_advances_responsibility_center_id_idx" ON "cash_advances"("responsibility_center_id");

-- CreateIndex
CREATE INDEX "cash_advances_project_id_idx" ON "cash_advances"("project_id");

-- CreateIndex
CREATE INDEX "cash_advances_company_status_idx" ON "cash_advances"("company_id", "status");

-- CreateIndex
CREATE INDEX "cash_advances_company_document_date_idx" ON "cash_advances"("company_id", "document_date");

-- CreateIndex
CREATE INDEX "cash_advances_party_id_idx" ON "cash_advances"("party_id");

-- CreateIndex
CREATE INDEX "cash_advances_company_temporary_transaction_no_idx" ON "cash_advances"("company_id", "temporary_transaction_no");

-- CreateIndex
CREATE UNIQUE INDEX "cash_advances_company_transaction_no_key" ON "cash_advances"("company_id", "transaction_no");

-- CreateIndex
CREATE INDEX "cash_advance_liquidation_batches_cash_advance_id_status_idx" ON "cash_advance_liquidation_batches"("cash_advance_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "cash_advance_liquidation_lines_batch_id_line_number_key" ON "cash_advance_liquidation_lines"("batch_id", "line_number");

-- CreateIndex
CREATE INDEX "cash_advance_settlement_documents_cash_advance_id_purpose_idx" ON "cash_advance_settlement_documents"("cash_advance_id", "purpose");

-- CreateIndex
CREATE UNIQUE INDEX "cash_advance_settlement_documents_document_type_document_id_key" ON "cash_advance_settlement_documents"("document_type", "document_id");

-- CreateIndex
CREATE INDEX "cash_advance_details_company_idx" ON "cash_advance_details"("company_id");

-- CreateIndex
CREATE INDEX "cash_advance_details_party_idx" ON "cash_advance_details"("party_id");

-- CreateIndex
CREATE INDEX "cash_advance_details_rc_idx" ON "cash_advance_details"("responsibility_center_id");

-- CreateIndex
CREATE UNIQUE INDEX "cash_advance_details_advance_line_key" ON "cash_advance_details"("cash_advance_id", "line_number");

-- CreateIndex
CREATE INDEX "petty_cash_vouchers_company_status_idx" ON "petty_cash_vouchers"("company_id", "status");

-- CreateIndex
CREATE INDEX "petty_cash_vouchers_company_document_date_idx" ON "petty_cash_vouchers"("company_id", "document_date");

-- CreateIndex
CREATE INDEX "petty_cash_vouchers_company_temporary_transaction_no_idx" ON "petty_cash_vouchers"("company_id", "temporary_transaction_no");

-- CreateIndex
CREATE INDEX "petty_cash_vouchers_party_id_idx" ON "petty_cash_vouchers"("party_id");

-- CreateIndex
CREATE INDEX "petty_cash_vouchers_project_id_idx" ON "petty_cash_vouchers"("project_id");

-- CreateIndex
CREATE UNIQUE INDEX "petty_cash_vouchers_company_transaction_no_key" ON "petty_cash_vouchers"("company_id", "transaction_no");

-- CreateIndex
CREATE INDEX "petty_cash_voucher_details_vat_type_id_idx" ON "petty_cash_voucher_details"("vat_type_id");

-- CreateIndex
CREATE INDEX "petty_cash_voucher_details_atc_id_idx" ON "petty_cash_voucher_details"("atc_id");

-- CreateIndex
CREATE INDEX "petty_cash_voucher_details_company_idx" ON "petty_cash_voucher_details"("company_id");

-- CreateIndex
CREATE INDEX "petty_cash_voucher_details_party_id_idx" ON "petty_cash_voucher_details"("party_id");

-- CreateIndex
CREATE INDEX "petty_cash_voucher_details_disbursement_type_id_idx" ON "petty_cash_voucher_details"("disbursement_type_id");

-- CreateIndex
CREATE INDEX "petty_cash_voucher_details_disbursement_account_id_idx" ON "petty_cash_voucher_details"("disbursement_account_id");

-- CreateIndex
CREATE UNIQUE INDEX "petty_cash_voucher_details_voucher_line_key" ON "petty_cash_voucher_details"("pcv_id", "line_number");

-- CreateIndex
CREATE INDEX "petty_cash_replenishments_company_status_idx" ON "petty_cash_replenishments"("company_id", "status");

-- CreateIndex
CREATE INDEX "petty_cash_replenishments_company_document_date_idx" ON "petty_cash_replenishments"("company_id", "document_date");

-- CreateIndex
CREATE INDEX "petty_cash_replenishments_party_id_idx" ON "petty_cash_replenishments"("party_id");

-- CreateIndex
CREATE INDEX "petty_cash_replenishments_project_id_idx" ON "petty_cash_replenishments"("project_id");

-- CreateIndex
CREATE INDEX "petty_cash_replenishments_company_temporary_transaction_no_idx" ON "petty_cash_replenishments"("company_id", "temporary_transaction_no");

-- CreateIndex
CREATE UNIQUE INDEX "petty_cash_replenishments_company_transaction_no_key" ON "petty_cash_replenishments"("company_id", "transaction_no");

-- CreateIndex
CREATE INDEX "petty_cash_replenishment_details_vat_type_id_idx" ON "petty_cash_replenishment_details"("vat_type_id");

-- CreateIndex
CREATE INDEX "petty_cash_replenishment_details_atc_id_idx" ON "petty_cash_replenishment_details"("atc_id");

-- CreateIndex
CREATE INDEX "petty_cash_replenishment_details_company_idx" ON "petty_cash_replenishment_details"("company_id");

-- CreateIndex
CREATE INDEX "petty_cash_replenishment_details_custodian_party_id_idx" ON "petty_cash_replenishment_details"("custodian_party_id");

-- CreateIndex
CREATE INDEX "petty_cash_replenishment_details_supplier_party_id_idx" ON "petty_cash_replenishment_details"("supplier_party_id");

-- CreateIndex
CREATE INDEX "petty_cash_replenishment_details_disbursement_type_id_idx" ON "petty_cash_replenishment_details"("disbursement_type_id");

-- CreateIndex
CREATE INDEX "petty_cash_replenishment_details_pcv_id_idx" ON "petty_cash_replenishment_details"("petty_cash_voucher_id");

-- CreateIndex
CREATE INDEX "petty_cash_replenishment_details_disbursement_account_id_idx" ON "petty_cash_replenishment_details"("disbursement_account_id");

-- CreateIndex
CREATE UNIQUE INDEX "petty_cash_replenishment_details_rep_line_key" ON "petty_cash_replenishment_details"("replenishment_id", "line_number");

-- CreateIndex
CREATE INDEX "petty_cash_count_sheets_company_status_idx" ON "petty_cash_count_sheets"("company_id", "status");

-- CreateIndex
CREATE INDEX "petty_cash_count_sheets_company_count_date_idx" ON "petty_cash_count_sheets"("company_id", "count_date");

-- CreateIndex
CREATE UNIQUE INDEX "petty_cash_count_sheets_company_sheet_no_key" ON "petty_cash_count_sheets"("company_id", "sheet_no");

-- CreateIndex
CREATE INDEX "petty_cash_count_denominations_count_sheet_id_idx" ON "petty_cash_count_denominations"("count_sheet_id");

-- CreateIndex
CREATE INDEX "petty_cash_count_checks_count_sheet_id_idx" ON "petty_cash_count_checks"("count_sheet_id");

-- CreateIndex
CREATE INDEX "petty_cash_count_vouchers_count_sheet_id_idx" ON "petty_cash_count_vouchers"("count_sheet_id");

-- CreateIndex
CREATE INDEX "revolving_funds_company_status_idx" ON "revolving_funds"("company_id", "status");

-- CreateIndex
CREATE INDEX "revolving_funds_company_document_date_idx" ON "revolving_funds"("company_id", "document_date");

-- CreateIndex
CREATE INDEX "revolving_funds_party_id_idx" ON "revolving_funds"("party_id");

-- CreateIndex
CREATE INDEX "revolving_funds_project_id_idx" ON "revolving_funds"("project_id");

-- CreateIndex
CREATE INDEX "revolving_funds_company_temporary_transaction_no_idx" ON "revolving_funds"("company_id", "temporary_transaction_no");

-- CreateIndex
CREATE UNIQUE INDEX "revolving_funds_company_transaction_no_key" ON "revolving_funds"("company_id", "transaction_no");

-- CreateIndex
CREATE INDEX "revolving_fund_details_vat_type_id_idx" ON "revolving_fund_details"("vat_type_id");

-- CreateIndex
CREATE INDEX "revolving_fund_details_atc_id_idx" ON "revolving_fund_details"("atc_id");

-- CreateIndex
CREATE INDEX "revolving_fund_details_company_idx" ON "revolving_fund_details"("company_id");

-- CreateIndex
CREATE INDEX "revolving_fund_details_party_id_idx" ON "revolving_fund_details"("party_id");

-- CreateIndex
CREATE INDEX "revolving_fund_details_disbursement_type_id_idx" ON "revolving_fund_details"("disbursement_type_id");

-- CreateIndex
CREATE INDEX "revolving_fund_details_disbursement_account_id_idx" ON "revolving_fund_details"("disbursement_account_id");

-- CreateIndex
CREATE UNIQUE INDEX "revolving_fund_details_fund_line_key" ON "revolving_fund_details"("fund_id", "line_number");

-- CreateIndex
CREATE INDEX "revolving_fund_replenishments_company_status_idx" ON "revolving_fund_replenishments"("company_id", "status");

-- CreateIndex
CREATE INDEX "revolving_fund_replenishments_company_document_date_idx" ON "revolving_fund_replenishments"("company_id", "document_date");

-- CreateIndex
CREATE INDEX "revolving_fund_replenishments_party_id_idx" ON "revolving_fund_replenishments"("party_id");

-- CreateIndex
CREATE INDEX "revolving_fund_replenishments_project_id_idx" ON "revolving_fund_replenishments"("project_id");

-- CreateIndex
CREATE INDEX "rfr_company_temp_transaction_no_idx" ON "revolving_fund_replenishments"("company_id", "temporary_transaction_no");

-- CreateIndex
CREATE UNIQUE INDEX "revolving_fund_replenishments_company_transaction_no_key" ON "revolving_fund_replenishments"("company_id", "transaction_no");

-- CreateIndex
CREATE INDEX "revolving_fund_replenishment_details_rf_id_idx" ON "revolving_fund_replenishment_details"("revolving_fund_id");

-- CreateIndex
CREATE INDEX "revolving_fund_replenishment_details_vat_type_id_idx" ON "revolving_fund_replenishment_details"("vat_type_id");

-- CreateIndex
CREATE INDEX "revolving_fund_replenishment_details_atc_id_idx" ON "revolving_fund_replenishment_details"("atc_id");

-- CreateIndex
CREATE INDEX "revolving_fund_replenishment_details_company_idx" ON "revolving_fund_replenishment_details"("company_id");

-- CreateIndex
CREATE INDEX "revolving_fund_replenishment_details_custodian_party_id_idx" ON "revolving_fund_replenishment_details"("custodian_party_id");

-- CreateIndex
CREATE INDEX "revolving_fund_replenishment_details_supplier_party_id_idx" ON "revolving_fund_replenishment_details"("supplier_party_id");

-- CreateIndex
CREATE INDEX "revolving_fund_replenishment_details_disbursement_type_id_idx" ON "revolving_fund_replenishment_details"("disbursement_type_id");

-- CreateIndex
CREATE INDEX "revolving_fund_replenishment_details_disbursement_account_idx" ON "revolving_fund_replenishment_details"("disbursement_account_id");

-- CreateIndex
CREATE UNIQUE INDEX "revolving_fund_replenishment_details_rep_line_key" ON "revolving_fund_replenishment_details"("replenishment_id", "line_number");

-- CreateIndex
CREATE INDEX "requests_for_payment_company_status_idx" ON "requests_for_payment"("company_id", "status");

-- CreateIndex
CREATE INDEX "requests_for_payment_company_document_date_idx" ON "requests_for_payment"("company_id", "document_date");

-- CreateIndex
CREATE INDEX "rfp_company_temp_transaction_no_idx" ON "requests_for_payment"("company_id", "temporary_transaction_no");

-- CreateIndex
CREATE INDEX "requests_for_payment_party_id_idx" ON "requests_for_payment"("party_id");

-- CreateIndex
CREATE INDEX "requests_for_payment_project_id_idx" ON "requests_for_payment"("project_id");

-- CreateIndex
CREATE INDEX "requests_for_payment_responsibility_center_id_idx" ON "requests_for_payment"("responsibility_center_id");

-- CreateIndex
CREATE INDEX "requests_for_payment_bank_id_idx" ON "requests_for_payment"("bank_id");

-- CreateIndex
CREATE UNIQUE INDEX "requests_for_payment_company_transaction_no_key" ON "requests_for_payment"("company_id", "transaction_no");

-- CreateIndex
CREATE INDEX "request_for_payment_details_company_idx" ON "request_for_payment_details"("company_id");

-- CreateIndex
CREATE INDEX "request_for_payment_details_responsibility_center_id_idx" ON "request_for_payment_details"("responsibility_center_id");

-- CreateIndex
CREATE UNIQUE INDEX "request_for_payment_details_request_line_key" ON "request_for_payment_details"("request_for_payment_id", "line_number");

-- CreateIndex
CREATE INDEX "billing_invoices_company_branch_status_idx" ON "billing_invoices"("company_id", "branch_unit_id", "status");

-- CreateIndex
CREATE INDEX "billing_invoices_company_document_date_idx" ON "billing_invoices"("company_id", "document_date");

-- CreateIndex
CREATE INDEX "billing_invoices_party_id_idx" ON "billing_invoices"("party_id");

-- CreateIndex
CREATE INDEX "billing_invoices_receivable_account_id_idx" ON "billing_invoices"("receivable_account_id");

-- CreateIndex
CREATE UNIQUE INDEX "billing_invoices_company_branch_transaction_no_key" ON "billing_invoices"("company_id", "branch_unit_id", "transaction_no");

-- CreateIndex
CREATE INDEX "billing_invoice_details_company_branch_idx" ON "billing_invoice_details"("company_id", "branch_unit_id");

-- CreateIndex
CREATE INDEX "billing_invoice_details_rc_idx" ON "billing_invoice_details"("responsibility_center_id");

-- CreateIndex
CREATE UNIQUE INDEX "billing_invoice_details_invoice_line_key" ON "billing_invoice_details"("billing_invoice_id", "line_number");

-- CreateIndex
CREATE INDEX "billings_company_branch_status_idx" ON "billings"("company_id", "branch_unit_id", "status");

-- CreateIndex
CREATE INDEX "billings_company_document_date_idx" ON "billings"("company_id", "document_date");

-- CreateIndex
CREATE INDEX "billings_company_temporary_id_idx" ON "billings"("company_id", "temporary_id");

-- CreateIndex
CREATE INDEX "billings_party_id_idx" ON "billings"("party_id");

-- CreateIndex
CREATE INDEX "billings_receivable_account_id_idx" ON "billings"("receivable_account_id");

-- CreateIndex
CREATE INDEX "billings_responsibility_center_id_idx" ON "billings"("responsibility_center_id");

-- CreateIndex
CREATE UNIQUE INDEX "billings_company_branch_transaction_no_key" ON "billings"("company_id", "branch_unit_id", "transaction_no");

-- CreateIndex
CREATE INDEX "billing_details_company_branch_idx" ON "billing_details"("company_id", "branch_unit_id");

-- CreateIndex
CREATE INDEX "billing_details_rc_idx" ON "billing_details"("responsibility_center_id");

-- CreateIndex
CREATE UNIQUE INDEX "billing_details_billing_line_key" ON "billing_details"("billing_id", "line_number");

-- CreateIndex
CREATE INDEX "billing_statements_company_branch_status_idx" ON "billing_statements"("company_id", "branch_unit_id", "status");

-- CreateIndex
CREATE INDEX "billing_statements_company_document_date_idx" ON "billing_statements"("company_id", "document_date");

-- CreateIndex
CREATE INDEX "billing_statements_party_id_idx" ON "billing_statements"("party_id");

-- CreateIndex
CREATE INDEX "billing_statements_receivable_account_id_idx" ON "billing_statements"("receivable_account_id");

-- CreateIndex
CREATE UNIQUE INDEX "billing_statements_company_branch_transaction_no_key" ON "billing_statements"("company_id", "branch_unit_id", "transaction_no");

-- CreateIndex
CREATE INDEX "billing_statement_details_company_branch_idx" ON "billing_statement_details"("company_id", "branch_unit_id");

-- CreateIndex
CREATE INDEX "billing_statement_details_rc_idx" ON "billing_statement_details"("responsibility_center_id");

-- CreateIndex
CREATE UNIQUE INDEX "billing_statement_details_billing_line_key" ON "billing_statement_details"("billing_statement_id", "line_number");

-- CreateIndex
CREATE INDEX "journal_vouchers_company_branch_status_idx" ON "journal_vouchers"("company_id", "branch_unit_id", "status");

-- CreateIndex
CREATE INDEX "journal_vouchers_company_document_date_idx" ON "journal_vouchers"("company_id", "document_date");

-- CreateIndex
CREATE UNIQUE INDEX "journal_vouchers_company_branch_transaction_no_key" ON "journal_vouchers"("company_id", "branch_unit_id", "transaction_no");

-- CreateIndex
CREATE INDEX "journal_entry_header_company_id_branch_unit_id_idx" ON "journal_entry_header"("company_id", "branch_unit_id");

-- CreateIndex
CREATE INDEX "journal_entry_header_reference_type_reference_id_idx" ON "journal_entry_header"("reference_type", "reference_id");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entry_header_company_jeno_key" ON "journal_entry_header"("company_id", "jeno");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entry_header_reference_key" ON "journal_entry_header"("company_id", "branch_unit_id", "reference_type", "reference_id");

-- CreateIndex
CREATE INDEX "journal_entry_detail_company_jeno_idx" ON "journal_entry_detail"("company_id", "jeno");

-- CreateIndex
CREATE INDEX "journal_entry_detail_account_id_idx" ON "journal_entry_detail"("account_id");

-- CreateIndex
CREATE INDEX "journal_entry_detail_responsibility_center_id_idx" ON "journal_entry_detail"("responsibility_center_id");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entry_detail_company_jeno_line_key" ON "journal_entry_detail"("company_id", "jeno", "line_number");

-- CreateIndex
CREATE INDEX "item_attributes_company_id_idx" ON "item_attributes"("company_id");

-- CreateIndex
CREATE INDEX "item_attributes_company_status_idx" ON "item_attributes"("company_id", "status");

-- CreateIndex
CREATE INDEX "item_attributes_company_usage_idx" ON "item_attributes"("company_id", "usage");

-- CreateIndex
CREATE UNIQUE INDEX "item_attributes_company_code_key" ON "item_attributes"("company_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "item_attributes_company_name_key" ON "item_attributes"("company_id", "name");

-- CreateIndex
CREATE INDEX "item_attribute_values_attribute_id_idx" ON "item_attribute_values"("attribute_id");

-- CreateIndex
CREATE INDEX "item_attribute_values_attribute_status_idx" ON "item_attribute_values"("attribute_id", "status");

-- CreateIndex
CREATE INDEX "item_attribute_values_attribute_sort_idx" ON "item_attribute_values"("attribute_id", "sort_order");

-- CreateIndex
CREATE INDEX "item_categories_company_id_idx" ON "item_categories"("company_id");

-- CreateIndex
CREATE INDEX "item_categories_company_status_idx" ON "item_categories"("company_id", "status");

-- CreateIndex
CREATE INDEX "item_categories_company_accounting_setup_mode_idx" ON "item_categories"("company_id", "accounting_setup_mode");

-- CreateIndex
CREATE INDEX "item_categories_company_parent_name_idx" ON "item_categories"("company_id", "parent_id", "name");

-- CreateIndex
CREATE INDEX "item_categories_parent_id_idx" ON "item_categories"("parent_id");

-- CreateIndex
CREATE UNIQUE INDEX "item_categories_company_code_key" ON "item_categories"("company_id", "code");

-- CreateIndex
CREATE INDEX "warehouses_company_id_idx" ON "warehouses"("company_id");

-- CreateIndex
CREATE INDEX "warehouses_company_status_idx" ON "warehouses"("company_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "warehouses_company_code_key" ON "warehouses"("company_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "warehouses_company_name_key" ON "warehouses"("company_id", "name");

-- CreateIndex
CREATE INDEX "warehouse_branches_unit_id_idx" ON "warehouse_branches"("unit_id");

-- CreateIndex
CREATE UNIQUE INDEX "warehouse_branches_warehouse_unit_key" ON "warehouse_branches"("warehouse_id", "unit_id");

-- CreateIndex
CREATE INDEX "warehouse_access_company_warehouse_idx" ON "warehouse_access"("company_id", "warehouse_id");

-- CreateIndex
CREATE INDEX "warehouse_access_company_user_idx" ON "warehouse_access"("company_id", "user_id");

-- CreateIndex
CREATE INDEX "warehouse_access_company_status_idx" ON "warehouse_access"("company_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "warehouse_access_company_warehouse_user_key" ON "warehouse_access"("company_id", "warehouse_id", "user_id");

-- CreateIndex
CREATE INDEX "unit_of_measurements_company_id_idx" ON "unit_of_measurements"("company_id");

-- CreateIndex
CREATE INDEX "unit_of_measurements_company_status_idx" ON "unit_of_measurements"("company_id", "status");

-- CreateIndex
CREATE INDEX "unit_of_measurements_company_quantity_mode_idx" ON "unit_of_measurements"("company_id", "quantity_mode");

-- CreateIndex
CREATE UNIQUE INDEX "unit_of_measurements_company_name_key" ON "unit_of_measurements"("company_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "unit_of_measurements_company_symbol_key" ON "unit_of_measurements"("company_id", "symbol");

-- CreateIndex
CREATE INDEX "item_basic_info_company_status_idx" ON "item_basic_info"("company_id", "status");

-- CreateIndex
CREATE INDEX "item_basic_info_category_id_idx" ON "item_basic_info"("category_id");

-- CreateIndex
CREATE INDEX "item_basic_info_unit_of_measurement_id_idx" ON "item_basic_info"("unit_of_measurement_id");

-- CreateIndex
CREATE INDEX "item_basic_info_responsibility_center_id_idx" ON "item_basic_info"("responsibility_center_id");

-- CreateIndex
CREATE UNIQUE INDEX "item_basic_info_company_code_key" ON "item_basic_info"("company_id", "item_code");

-- CreateIndex
CREATE UNIQUE INDEX "item_pricing_item_id_key" ON "item_pricing"("item_id");

-- CreateIndex
CREATE INDEX "item_pricing_company_id_idx" ON "item_pricing"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "item_pricing_company_item_id_key" ON "item_pricing"("company_id", "item_id");

-- CreateIndex
CREATE INDEX "approver_setups_company_id_idx" ON "approver_setups"("company_id");

-- CreateIndex
CREATE INDEX "approver_setups_module_scope_idx" ON "approver_setups"("module_scope");

-- CreateIndex
CREATE INDEX "approver_setups_status_idx" ON "approver_setups"("status");

-- CreateIndex
CREATE INDEX "approver_setup_users_user_id_idx" ON "approver_setup_users"("user_id");

-- CreateIndex
CREATE INDEX "approval_rules_approver_setup_id_idx" ON "approval_rules"("approver_setup_id");

-- CreateIndex
CREATE INDEX "approval_rules_company_id_idx" ON "approval_rules"("company_id");

-- CreateIndex
CREATE INDEX "approval_rules_module_scope_idx" ON "approval_rules"("module_scope");

-- CreateIndex
CREATE INDEX "approval_rules_status_idx" ON "approval_rules"("status");

-- CreateIndex
CREATE INDEX "approval_transactions_company_id_idx" ON "approval_transactions"("company_id");

-- CreateIndex
CREATE INDEX "approval_transactions_module_scope_idx" ON "approval_transactions"("module_scope");

-- CreateIndex
CREATE INDEX "approval_transactions_rule_id_idx" ON "approval_transactions"("rule_id");

-- CreateIndex
CREATE INDEX "approval_transactions_status_idx" ON "approval_transactions"("status");

-- CreateIndex
CREATE UNIQUE INDEX "approval_transactions_company_id_module_scope_reference_no_key" ON "approval_transactions"("company_id", "module_scope", "reference_no");

-- CreateIndex
CREATE INDEX "approval_transaction_approvers_user_id_idx" ON "approval_transaction_approvers"("user_id");

-- CreateIndex
CREATE INDEX "approval_transaction_approvers_sequence_idx" ON "approval_transaction_approvers"("sequence");

-- CreateIndex
CREATE INDEX "approval_transaction_approvers_status_idx" ON "approval_transaction_approvers"("status");

-- CreateIndex
CREATE INDEX "module_fields_module_id_is_visible_sort_order_idx" ON "module_fields"("module_id", "is_visible", "sort_order");

-- CreateIndex
CREATE UNIQUE INDEX "module_fields_module_id_field_key_key" ON "module_fields"("module_id", "field_key");

-- CreateIndex
CREATE UNIQUE INDEX "taxes_source_key_key" ON "taxes"("source_key");

-- CreateIndex
CREATE INDEX "taxes_transaction_type_idx" ON "taxes"("transaction_type");

-- CreateIndex
CREATE INDEX "taxes_tax_type_idx" ON "taxes"("tax_type");

-- CreateIndex
CREATE INDEX "taxes_tax_code_idx" ON "taxes"("tax_code");

-- CreateIndex
CREATE INDEX "taxes_official_atc_code_idx" ON "taxes"("official_atc_code");

-- CreateIndex
CREATE INDEX "taxes_status_idx" ON "taxes"("status");

-- CreateIndex
CREATE INDEX "taxes_transaction_type_tax_type_sort_order_idx" ON "taxes"("transaction_type", "tax_type", "sort_order");

-- CreateIndex
CREATE INDEX "form_signatory_setups_company_id_idx" ON "form_signatory_setups"("company_id");

-- CreateIndex
CREATE INDEX "form_signatory_setups_unit_id_idx" ON "form_signatory_setups"("unit_id");

-- CreateIndex
CREATE INDEX "form_signatory_setups_module_id_idx" ON "form_signatory_setups"("module_id");

-- CreateIndex
CREATE UNIQUE INDEX "form_signatory_setups_company_id_unit_id_module_id_key" ON "form_signatory_setups"("company_id", "unit_id", "module_id");

-- CreateIndex
CREATE INDEX "form_signatory_rows_setup_id_idx" ON "form_signatory_rows"("setup_id");

-- CreateIndex
CREATE INDEX "transaction_number_sequences_branch_unit_id_idx" ON "transaction_number_sequences"("branch_unit_id");

-- CreateIndex
CREATE INDEX "transaction_number_sequences_module_id_idx" ON "transaction_number_sequences"("module_id");

-- CreateIndex
CREATE UNIQUE INDEX "transaction_number_sequences_module_id_branch_unit_id_key" ON "transaction_number_sequences"("module_id", "branch_unit_id");

-- CreateIndex
CREATE INDEX "chart_accounts_parent_account_id_idx" ON "chart_accounts"("parent_account_id");

-- CreateIndex
CREATE INDEX "chart_accounts_status_idx" ON "chart_accounts"("status");

-- CreateIndex
CREATE INDEX "chart_accounts_company_status_idx" ON "chart_accounts"("company_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "chart_accounts_company_account_code_key" ON "chart_accounts"("company_id", "account_code");

-- CreateIndex
CREATE INDEX "company_account_mappings_chart_account_id_idx" ON "company_account_mappings"("chart_account_id");

-- CreateIndex
CREATE UNIQUE INDEX "company_account_mappings_company_module_role_key" ON "company_account_mappings"("company_id", "module_code", "account_role");

-- CreateIndex
CREATE INDEX "default_accounts_company_status_idx" ON "default_accounts"("company_id", "status");

-- CreateIndex
CREATE INDEX "default_accounts_expense_coa_id_idx" ON "default_accounts"("expense_coa_id");

-- CreateIndex
CREATE INDEX "default_accounts_revenue_coa_id_idx" ON "default_accounts"("revenue_coa_id");

-- CreateIndex
CREATE INDEX "default_accounts_asset_coa_id_idx" ON "default_accounts"("asset_coa_id");

-- CreateIndex
CREATE INDEX "default_accounts_accumulated_depreciation_coa_id_idx" ON "default_accounts"("accumulated_depreciation_coa_id");

-- CreateIndex
CREATE UNIQUE INDEX "default_accounts_company_type_name_key" ON "default_accounts"("company_id", "type", "name");

-- CreateIndex
CREATE INDEX "bank_accounts_coa_id_idx" ON "bank_accounts"("coa_id");

-- CreateIndex
CREATE INDEX "bank_accounts_status_idx" ON "bank_accounts"("status");

-- CreateIndex
CREATE INDEX "bank_accounts_company_status_idx" ON "bank_accounts"("company_id", "status");

-- CreateIndex
CREATE INDEX "bank_accounts_company_bank_branch_number_idx" ON "bank_accounts"("company_id", "bank_name", "branch", "account_number");

-- CreateIndex
CREATE INDEX "services_maintenance_company_id_idx" ON "services_maintenance"("company_id");

-- CreateIndex
CREATE INDEX "services_maintenance_company_status_idx" ON "services_maintenance"("company_id", "status");

-- CreateIndex
CREATE INDEX "services_maintenance_revenue_coa_id_idx" ON "services_maintenance"("revenue_coa_id");

-- CreateIndex
CREATE UNIQUE INDEX "services_maintenance_company_service_name_unique" ON "services_maintenance"("company_id", "service_name");

-- CreateIndex
CREATE INDEX "terms_company_id_idx" ON "terms"("company_id");

-- CreateIndex
CREATE INDEX "terms_company_status_idx" ON "terms"("company_id", "status");

-- CreateIndex
CREATE INDEX "terms_company_term_type_idx" ON "terms"("company_id", "term_type");

-- CreateIndex
CREATE INDEX "project_maintenance_company_id_idx" ON "project_maintenance"("company_id");

-- CreateIndex
CREATE INDEX "project_maintenance_company_status_idx" ON "project_maintenance"("company_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "project_maintenance_company_project_code_key" ON "project_maintenance"("company_id", "project_code");

-- CreateIndex
CREATE UNIQUE INDEX "project_maintenance_company_project_name_key" ON "project_maintenance"("company_id", "project_name");

-- CreateIndex
CREATE INDEX "payment_types_company_id_idx" ON "payment_types"("company_id");

-- CreateIndex
CREATE INDEX "payment_types_company_sort_order_idx" ON "payment_types"("company_id", "sort_order");

-- CreateIndex
CREATE INDEX "payment_types_company_status_idx" ON "payment_types"("company_id", "status");

-- CreateIndex
CREATE INDEX "payment_types_company_classification_idx" ON "payment_types"("company_id", "classification");

-- CreateIndex
CREATE UNIQUE INDEX "payment_types_company_name_key" ON "payment_types"("company_id", "name");

-- CreateIndex
CREATE INDEX "discounts_chart_account_id_idx" ON "discounts"("chart_account_id");

-- CreateIndex
CREATE INDEX "discounts_company_status_idx" ON "discounts"("company_id", "status");

-- CreateIndex
CREATE INDEX "discounts_company_type_idx" ON "discounts"("company_id", "type");

-- CreateIndex
CREATE UNIQUE INDEX "discounts_company_name_key" ON "discounts"("company_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "discounts_company_chart_account_key" ON "discounts"("company_id", "chart_account_id");

-- CreateIndex
CREATE INDEX "responsibility_centers_company_type_idx" ON "responsibility_centers"("company_id", "type_id");

-- CreateIndex
CREATE INDEX "responsibility_centers_company_status_idx" ON "responsibility_centers"("company_id", "status");

-- CreateIndex
CREATE INDEX "responsibility_centers_company_category_idx" ON "responsibility_centers"("company_id", "category");

-- CreateIndex
CREATE INDEX "responsibility_centers_company_financial_type_idx" ON "responsibility_centers"("company_id", "financial_type");

-- CreateIndex
CREATE INDEX "responsibility_centers_company_parent_idx" ON "responsibility_centers"("company_id", "parent_id");

-- CreateIndex
CREATE UNIQUE INDEX "responsibility_centers_company_code_key" ON "responsibility_centers"("company_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "responsibility_centers_company_name_key" ON "responsibility_centers"("company_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "responsibility_center_classifications_code_key" ON "responsibility_center_classifications"("code");

-- CreateIndex
CREATE UNIQUE INDEX "responsibility_center_classifications_name_key" ON "responsibility_center_classifications"("name");

-- CreateIndex
CREATE INDEX "responsibility_center_classifications_status_idx" ON "responsibility_center_classifications"("status");

-- CreateIndex
CREATE INDEX "responsibility_center_types_status_idx" ON "responsibility_center_types"("status");

-- CreateIndex
CREATE INDEX "responsibility_center_types_classification_idx" ON "responsibility_center_types"("classification_id");

-- CreateIndex
CREATE UNIQUE INDEX "responsibility_center_types_classification_name_key" ON "responsibility_center_types"("classification_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "responsibility_center_types_classification_prefix_key" ON "responsibility_center_types"("classification_id", "code_prefix");

-- CreateIndex
CREATE INDEX "parties_company_id_idx" ON "parties"("company_id");

-- CreateIndex
CREATE INDEX "parties_company_status_idx" ON "parties"("company_id", "status");

-- CreateIndex
CREATE INDEX "parties_company_classification_idx" ON "parties"("company_id", "classification");

-- CreateIndex
CREATE INDEX "parties_party_entity_type_id_idx" ON "parties"("party_entity_type_id");

-- CreateIndex
CREATE INDEX "parties_term_id_idx" ON "parties"("term_id");

-- CreateIndex
CREATE INDEX "parties_default_responsibility_center_id_idx" ON "parties"("default_responsibility_center_id");

-- CreateIndex
CREATE INDEX "parties_default_payment_type_id_idx" ON "parties"("default_payment_type_id");

-- CreateIndex
CREATE INDEX "parties_default_bank_account_id_idx" ON "parties"("default_bank_account_id");

-- CreateIndex
CREATE INDEX "parties_default_receivable_account_id_idx" ON "parties"("default_receivable_account_id");

-- CreateIndex
CREATE INDEX "parties_customer_advance_account_id_idx" ON "parties"("customer_advance_account_id");

-- CreateIndex
CREATE INDEX "parties_default_payable_account_id_idx" ON "parties"("default_payable_account_id");

-- CreateIndex
CREATE INDEX "parties_vendor_advance_account_id_idx" ON "parties"("vendor_advance_account_id");

-- CreateIndex
CREATE INDEX "parties_employee_advance_account_id_idx" ON "parties"("employee_advance_account_id");

-- CreateIndex
CREATE INDEX "parties_employee_advance_disbursement_type_id_idx" ON "parties"("employee_advance_disbursement_type_id");

-- CreateIndex
CREATE INDEX "parties_employee_payable_account_id_idx" ON "parties"("employee_payable_account_id");

-- CreateIndex
CREATE UNIQUE INDEX "parties_company_code_key" ON "parties"("company_id", "party_code_no");

-- CreateIndex
CREATE UNIQUE INDEX "parties_company_user_key" ON "parties"("company_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "party_entity_types_name_key" ON "party_entity_types"("name");

-- CreateIndex
CREATE INDEX "party_entity_types_classification_status_sort_idx" ON "party_entity_types"("classification", "status", "sort_order");

-- CreateIndex
CREATE INDEX "party_addresses_party_id_idx" ON "party_addresses"("party_id");

-- CreateIndex
CREATE INDEX "tax_posting_rules_resolution_idx" ON "tax_posting_rules"("tax_id", "transaction_scope", "posting_event", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "tax_posting_rules_tax_scope_event_role_key" ON "tax_posting_rules"("tax_id", "transaction_scope", "posting_event", "account_role");

-- CreateIndex
CREATE INDEX "credit_debit_maintenance_company_id_status_idx" ON "credit_debit_maintenance"("company_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "credit_debit_maintenance_company_kind_name_key" ON "credit_debit_maintenance"("company_id", "memo_kind", "normalized_name");

-- CreateIndex
CREATE UNIQUE INDEX "credit_debit_maintenance_company_seed_key" ON "credit_debit_maintenance"("company_id", "seed_key");

-- CreateIndex
CREATE INDEX "customized_report_layout_company_module_idx" ON "customized_report_layouts"("company_id", "module_code");

-- CreateIndex
CREATE UNIQUE INDEX "customized_report_layout_company_branch_module_key" ON "customized_report_layouts"("company_id", "branch_unit_id", "module_code");

-- CreateIndex
CREATE UNIQUE INDEX "ocr_module_configs_company_id_module_code_key" ON "ocr_module_configs"("company_id", "module_code");

-- CreateIndex
CREATE INDEX "purchase_request_company_status_idx" ON "purchase_request"("company_id", "status");

-- CreateIndex
CREATE INDEX "purchase_request_branch_unit_id_idx" ON "purchase_request"("branch_unit_id");

-- CreateIndex
CREATE INDEX "purchase_request_party_id_idx" ON "purchase_request"("party_id");

-- CreateIndex
CREATE INDEX "purchase_request_project_id_idx" ON "purchase_request"("project_id");

-- CreateIndex
CREATE INDEX "purchase_request_company_temporary_id_idx" ON "purchase_request"("company_id", "temporary_id");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_request_company_branch_trans_no_key" ON "purchase_request"("company_id", "branch_unit_id", "trans_no");

-- CreateIndex
CREATE INDEX "purchase_request_entries_company_id_idx" ON "purchase_request_entries"("company_id");

-- CreateIndex
CREATE INDEX "purchase_request_entries_branch_unit_id_idx" ON "purchase_request_entries"("branch_unit_id");

-- CreateIndex
CREATE INDEX "purchase_request_entries_rc_id_idx" ON "purchase_request_entries"("responsibility_center_id");

-- CreateIndex
CREATE INDEX "purchase_request_entries_service_maintenance_id_idx" ON "purchase_request_entries"("service_maintenance_id");

-- CreateIndex
CREATE INDEX "purchase_request_entries_item_id_idx" ON "purchase_request_entries"("item_id");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_request_entries_request_line_no_key" ON "purchase_request_entries"("purchase_request_id", "line_no");

-- CreateIndex
CREATE INDEX "purchase_order_company_status_idx" ON "purchase_order"("company_id", "status");

-- CreateIndex
CREATE INDEX "purchase_order_branch_unit_id_idx" ON "purchase_order"("branch_unit_id");

-- CreateIndex
CREATE INDEX "purchase_order_party_id_idx" ON "purchase_order"("party_id");

-- CreateIndex
CREATE INDEX "purchase_order_project_id_idx" ON "purchase_order"("project_id");

-- CreateIndex
CREATE INDEX "purchase_order_term_id_idx" ON "purchase_order"("term_id");

-- CreateIndex
CREATE INDEX "purchase_order_purchase_request_id_idx" ON "purchase_order"("purchase_request_id");

-- CreateIndex
CREATE INDEX "purchase_order_company_temporary_id_idx" ON "purchase_order"("company_id", "temporary_id");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_order_company_branch_trans_no_key" ON "purchase_order"("company_id", "branch_unit_id", "trans_no");

-- CreateIndex
CREATE INDEX "purchase_order_entries_company_id_idx" ON "purchase_order_entries"("company_id");

-- CreateIndex
CREATE INDEX "purchase_order_entries_branch_unit_id_idx" ON "purchase_order_entries"("branch_unit_id");

-- CreateIndex
CREATE INDEX "purchase_order_entries_pr_entry_id_idx" ON "purchase_order_entries"("purchase_request_entry_id");

-- CreateIndex
CREATE INDEX "purchase_order_entries_rc_id_idx" ON "purchase_order_entries"("responsibility_center_id");

-- CreateIndex
CREATE INDEX "purchase_order_entries_service_id_idx" ON "purchase_order_entries"("service_maintenance_id");

-- CreateIndex
CREATE INDEX "purchase_order_entries_item_id_idx" ON "purchase_order_entries"("item_id");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_order_entries_order_line_no_key" ON "purchase_order_entries"("purchase_order_id", "line_no");

-- CreateIndex
CREATE INDEX "ap_vouchers_company_branch_status_idx" ON "accounts_payable_vouchers"("company_id", "branch_unit_id", "status");

-- CreateIndex
CREATE INDEX "ap_vouchers_company_document_date_idx" ON "accounts_payable_vouchers"("company_id", "document_date");

-- CreateIndex
CREATE INDEX "ap_vouchers_party_id_idx" ON "accounts_payable_vouchers"("party_id");

-- CreateIndex
CREATE INDEX "ap_vouchers_company_party_invoice_idx" ON "accounts_payable_vouchers"("company_id", "party_id", "supplier_invoice_no");

-- CreateIndex
CREATE INDEX "ap_vouchers_credit_account_id_idx" ON "accounts_payable_vouchers"("credit_account_id");

-- CreateIndex
CREATE INDEX "ap_vouchers_responsibility_center_id_idx" ON "accounts_payable_vouchers"("responsibility_center_id");

-- CreateIndex
CREATE INDEX "accounts_payable_vouchers_company_temporary_id_idx" ON "accounts_payable_vouchers"("company_id", "temporary_id");

-- CreateIndex
CREATE UNIQUE INDEX "ap_vouchers_company_branch_transaction_no_key" ON "accounts_payable_vouchers"("company_id", "branch_unit_id", "transaction_no");

-- CreateIndex
CREATE INDEX "ap_voucher_details_company_branch_idx" ON "accounts_payable_voucher_details"("company_id", "branch_unit_id");

-- CreateIndex
CREATE INDEX "ap_voucher_details_party_id_idx" ON "accounts_payable_voucher_details"("party_id");

-- CreateIndex
CREATE INDEX "ap_voucher_details_expense_account_idx" ON "accounts_payable_voucher_details"("expense_account_id");

-- CreateIndex
CREATE INDEX "ap_voucher_details_rc_idx" ON "accounts_payable_voucher_details"("responsibility_center_id");

-- CreateIndex
CREATE UNIQUE INDEX "ap_voucher_details_apv_line_key" ON "accounts_payable_voucher_details"("apv_id", "line_number");

-- CreateIndex
CREATE INDEX "advances_to_suppliers_branch_unit_id_idx" ON "advances_to_suppliers"("branch_unit_id");

-- CreateIndex
CREATE INDEX "advances_to_suppliers_disbursement_type_id_idx" ON "advances_to_suppliers"("disbursement_type_id");

-- CreateIndex
CREATE INDEX "advances_to_suppliers_disbursement_account_id_idx" ON "advances_to_suppliers"("disbursement_account_id");

-- CreateIndex
CREATE INDEX "advances_to_suppliers_responsibility_center_id_idx" ON "advances_to_suppliers"("responsibility_center_id");

-- CreateIndex
CREATE INDEX "advances_to_suppliers_project_id_idx" ON "advances_to_suppliers"("project_id");

-- CreateIndex
CREATE INDEX "advances_to_suppliers_company_status_idx" ON "advances_to_suppliers"("company_id", "status");

-- CreateIndex
CREATE INDEX "advances_to_suppliers_company_document_date_idx" ON "advances_to_suppliers"("company_id", "document_date");

-- CreateIndex
CREATE INDEX "advances_to_suppliers_party_id_idx" ON "advances_to_suppliers"("party_id");

-- CreateIndex
CREATE INDEX "advances_to_suppliers_company_temporary_transaction_no_idx" ON "advances_to_suppliers"("company_id", "temporary_transaction_no");

-- CreateIndex
CREATE UNIQUE INDEX "advances_to_suppliers_company_transaction_no_key" ON "advances_to_suppliers"("company_id", "transaction_no");

-- CreateIndex
CREATE INDEX "item_suppliers_supplier_id_idx" ON "item_suppliers"("supplier_id");

-- CreateIndex
CREATE UNIQUE INDEX "item_suppliers_item_id_supplier_id_key" ON "item_suppliers"("item_id", "supplier_id");

-- CreateIndex
CREATE INDEX "credit_memos_company_branch_status_idx" ON "credit_memos"("company_id", "branch_unit_id", "status");

-- CreateIndex
CREATE INDEX "credit_memos_company_document_date_idx" ON "credit_memos"("company_id", "document_date");

-- CreateIndex
CREATE INDEX "credit_memos_party_id_idx" ON "credit_memos"("party_id");

-- CreateIndex
CREATE INDEX "credit_memos_rc_id_idx" ON "credit_memos"("responsibility_center_id");

-- CreateIndex
CREATE INDEX "credit_memos_project_id_idx" ON "credit_memos"("project_id");

-- CreateIndex
CREATE UNIQUE INDEX "credit_memos_company_branch_transaction_no_key" ON "credit_memos"("company_id", "branch_unit_id", "transaction_no");

-- CreateIndex
CREATE INDEX "debit_memos_company_branch_status_idx" ON "debit_memos"("company_id", "branch_unit_id", "status");

-- CreateIndex
CREATE INDEX "debit_memos_company_document_date_idx" ON "debit_memos"("company_id", "document_date");

-- CreateIndex
CREATE INDEX "debit_memos_party_id_idx" ON "debit_memos"("party_id");

-- CreateIndex
CREATE INDEX "debit_memos_rc_id_idx" ON "debit_memos"("responsibility_center_id");

-- CreateIndex
CREATE INDEX "debit_memos_project_id_idx" ON "debit_memos"("project_id");

-- CreateIndex
CREATE UNIQUE INDEX "debit_memos_company_branch_transaction_no_key" ON "debit_memos"("company_id", "branch_unit_id", "transaction_no");

-- CreateIndex
CREATE INDEX "service_invoices_company_branch_status_idx" ON "service_invoices"("company_id", "branch_unit_id", "status");

-- CreateIndex
CREATE INDEX "service_invoices_company_document_date_idx" ON "service_invoices"("company_id", "document_date");

-- CreateIndex
CREATE INDEX "service_invoices_party_id_idx" ON "service_invoices"("party_id");

-- CreateIndex
CREATE INDEX "service_invoices_receivable_account_id_idx" ON "service_invoices"("receivable_account_id");

-- CreateIndex
CREATE UNIQUE INDEX "service_invoices_company_branch_transaction_no_key" ON "service_invoices"("company_id", "branch_unit_id", "transaction_no");

-- CreateIndex
CREATE INDEX "service_invoice_details_company_branch_idx" ON "service_invoice_details"("company_id", "branch_unit_id");

-- CreateIndex
CREATE INDEX "service_invoice_details_rc_idx" ON "service_invoice_details"("responsibility_center_id");

-- CreateIndex
CREATE UNIQUE INDEX "service_invoice_details_invoice_line_key" ON "service_invoice_details"("service_invoice_id", "line_number");

-- CreateIndex
CREATE INDEX "official_receipts_company_branch_status_idx" ON "official_receipts"("company_id", "branch_unit_id", "status");

-- CreateIndex
CREATE INDEX "official_receipts_company_document_date_idx" ON "official_receipts"("company_id", "document_date");

-- CreateIndex
CREATE INDEX "official_receipts_party_id_idx" ON "official_receipts"("party_id");

-- CreateIndex
CREATE INDEX "official_receipts_payment_id_idx" ON "official_receipts"("payment_id");

-- CreateIndex
CREATE INDEX "official_receipts_receivable_account_id_idx" ON "official_receipts"("receivable_account_id");

-- CreateIndex
CREATE UNIQUE INDEX "official_receipts_company_branch_transaction_no_key" ON "official_receipts"("company_id", "branch_unit_id", "transaction_no");

-- CreateIndex
CREATE INDEX "official_receipt_details_company_branch_idx" ON "official_receipt_details"("company_id", "branch_unit_id");

-- CreateIndex
CREATE INDEX "official_receipt_details_rc_idx" ON "official_receipt_details"("responsibility_center_id");

-- CreateIndex
CREATE UNIQUE INDEX "official_receipt_details_receipt_line_key" ON "official_receipt_details"("official_receipt_id", "line_number");

-- CreateIndex
CREATE INDEX "collection_receipts_company_branch_status_idx" ON "collection_receipts"("company_id", "branch_unit_id", "status");

-- CreateIndex
CREATE INDEX "collection_receipts_company_temporary_id_idx" ON "collection_receipts"("company_id", "temporary_id");

-- CreateIndex
CREATE INDEX "collection_receipts_company_document_date_idx" ON "collection_receipts"("company_id", "document_date");

-- CreateIndex
CREATE INDEX "collection_receipts_party_id_idx" ON "collection_receipts"("party_id");

-- CreateIndex
CREATE INDEX "collection_receipts_payment_id_idx" ON "collection_receipts"("payment_id");

-- CreateIndex
CREATE INDEX "collection_receipts_receivable_account_id_idx" ON "collection_receipts"("receivable_account_id");

-- CreateIndex
CREATE UNIQUE INDEX "collection_receipts_company_branch_transaction_no_key" ON "collection_receipts"("company_id", "branch_unit_id", "transaction_no");

-- CreateIndex
CREATE INDEX "collection_receipt_details_company_branch_idx" ON "collection_receipt_details"("company_id", "branch_unit_id");

-- CreateIndex
CREATE INDEX "collection_receipt_details_rc_idx" ON "collection_receipt_details"("responsibility_center_id");

-- CreateIndex
CREATE UNIQUE INDEX "collection_receipt_details_receipt_line_key" ON "collection_receipt_details"("collection_receipt_id", "line_number");

-- CreateIndex
CREATE INDEX "acknowledgement_receipts_company_branch_status_idx" ON "acknowledgement_receipts"("company_id", "branch_unit_id", "status");

-- CreateIndex
CREATE INDEX "acknowledgement_receipts_company_document_date_idx" ON "acknowledgement_receipts"("company_id", "document_date");

-- CreateIndex
CREATE INDEX "acknowledgement_receipts_party_id_idx" ON "acknowledgement_receipts"("party_id");

-- CreateIndex
CREATE INDEX "acknowledgement_receipts_payment_id_idx" ON "acknowledgement_receipts"("payment_id");

-- CreateIndex
CREATE INDEX "acknowledgement_receipts_receivable_account_id_idx" ON "acknowledgement_receipts"("receivable_account_id");

-- CreateIndex
CREATE UNIQUE INDEX "acknowledgement_receipts_company_branch_transaction_no_key" ON "acknowledgement_receipts"("company_id", "branch_unit_id", "transaction_no");

-- CreateIndex
CREATE INDEX "acknowledgement_receipt_details_company_branch_idx" ON "acknowledgement_receipt_details"("company_id", "branch_unit_id");

-- CreateIndex
CREATE INDEX "acknowledgement_receipt_details_rc_idx" ON "acknowledgement_receipt_details"("responsibility_center_id");

-- CreateIndex
CREATE UNIQUE INDEX "acknowledgement_receipt_details_receipt_line_key" ON "acknowledgement_receipt_details"("acknowledgement_receipt_id", "line_number");

-- CreateIndex
CREATE INDEX "provisional_receipts_company_branch_status_idx" ON "provisional_receipts"("company_id", "branch_unit_id", "status");

-- CreateIndex
CREATE INDEX "provisional_receipts_company_document_date_idx" ON "provisional_receipts"("company_id", "document_date");

-- CreateIndex
CREATE INDEX "provisional_receipts_party_id_idx" ON "provisional_receipts"("party_id");

-- CreateIndex
CREATE INDEX "provisional_receipts_payment_id_idx" ON "provisional_receipts"("payment_id");

-- CreateIndex
CREATE INDEX "provisional_receipts_receivable_account_id_idx" ON "provisional_receipts"("receivable_account_id");

-- CreateIndex
CREATE UNIQUE INDEX "provisional_receipts_company_branch_transaction_no_key" ON "provisional_receipts"("company_id", "branch_unit_id", "transaction_no");

-- CreateIndex
CREATE INDEX "provisional_receipt_details_company_branch_idx" ON "provisional_receipt_details"("company_id", "branch_unit_id");

-- CreateIndex
CREATE INDEX "provisional_receipt_details_rc_idx" ON "provisional_receipt_details"("responsibility_center_id");

-- CreateIndex
CREATE UNIQUE INDEX "provisional_receipt_details_receipt_line_key" ON "provisional_receipt_details"("provisional_receipt_id", "line_number");

-- CreateIndex
CREATE INDEX "sales_invoices_company_branch_status_idx" ON "sales_invoices"("company_id", "branch_unit_id", "status");

-- CreateIndex
CREATE INDEX "sales_invoices_company_invoice_date_idx" ON "sales_invoices"("company_id", "invoice_date");

-- CreateIndex
CREATE INDEX "sales_invoices_party_id_idx" ON "sales_invoices"("party_id");

-- CreateIndex
CREATE INDEX "sales_invoices_party_address_id_idx" ON "sales_invoices"("party_address_id");

-- CreateIndex
CREATE INDEX "sales_invoices_project_id_idx" ON "sales_invoices"("project_id");

-- CreateIndex
CREATE INDEX "sales_invoices_term_id_idx" ON "sales_invoices"("term_id");

-- CreateIndex
CREATE INDEX "sales_invoices_responsibility_center_id_idx" ON "sales_invoices"("responsibility_center_id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_invoices_company_branch_transaction_no_key" ON "sales_invoices"("company_id", "branch_unit_id", "transaction_no");

-- CreateIndex
CREATE INDEX "sales_invoice_delivery_receipts_delivery_receipt_id_idx" ON "sales_invoice_delivery_receipts"("delivery_receipt_id");

-- CreateIndex
CREATE INDEX "sales_quotations_company_temporary_id_idx" ON "sales_quotations"("company_id", "temporary_id");

-- CreateIndex
CREATE INDEX "sales_quotations_company_branch_status_idx" ON "sales_quotations"("company_id", "branch_unit_id", "status");

-- CreateIndex
CREATE INDEX "sales_quotations_company_quotation_date_idx" ON "sales_quotations"("company_id", "quotation_date");

-- CreateIndex
CREATE UNIQUE INDEX "sales_quotations_company_branch_transaction_no_key" ON "sales_quotations"("company_id", "branch_unit_id", "transaction_no");

-- CreateIndex
CREATE INDEX "sales_quotation_entries_company_id_idx" ON "sales_quotation_entries"("company_id");

-- CreateIndex
CREATE INDEX "sales_quotation_entries_branch_unit_id_idx" ON "sales_quotation_entries"("branch_unit_id");

-- CreateIndex
CREATE INDEX "sales_quotation_entries_discount_maintenance_id_idx" ON "sales_quotation_entries"("discount_maintenance_id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_quotation_entries_quotation_line_no_key" ON "sales_quotation_entries"("sales_quotation_id", "line_no");

-- CreateIndex
CREATE INDEX "sales_orders_company_temporary_id_idx" ON "sales_orders"("company_id", "temporary_id");

-- CreateIndex
CREATE INDEX "sales_orders_company_branch_status_idx" ON "sales_orders"("company_id", "branch_unit_id", "status");

-- CreateIndex
CREATE INDEX "sales_orders_company_order_date_idx" ON "sales_orders"("company_id", "order_date");

-- CreateIndex
CREATE UNIQUE INDEX "sales_orders_company_branch_transaction_no_key" ON "sales_orders"("company_id", "branch_unit_id", "transaction_no");

-- CreateIndex
CREATE INDEX "sales_order_entries_company_id_idx" ON "sales_order_entries"("company_id");

-- CreateIndex
CREATE INDEX "sales_order_entries_branch_unit_id_idx" ON "sales_order_entries"("branch_unit_id");

-- CreateIndex
CREATE INDEX "sales_order_entries_discount_maintenance_id_idx" ON "sales_order_entries"("discount_maintenance_id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_order_entries_order_line_no_key" ON "sales_order_entries"("sales_order_id", "line_no");

-- CreateIndex
CREATE INDEX "delivery_receipts_company_temporary_id_idx" ON "delivery_receipts"("company_id", "temporary_id");

-- CreateIndex
CREATE INDEX "delivery_receipts_company_branch_status_idx" ON "delivery_receipts"("company_id", "branch_unit_id", "status");

-- CreateIndex
CREATE INDEX "delivery_receipts_company_document_date_idx" ON "delivery_receipts"("company_id", "document_date");

-- CreateIndex
CREATE INDEX "delivery_receipts_party_id_idx" ON "delivery_receipts"("party_id");

-- CreateIndex
CREATE INDEX "delivery_receipts_party_address_id_idx" ON "delivery_receipts"("party_address_id");

-- CreateIndex
CREATE INDEX "delivery_receipts_project_id_idx" ON "delivery_receipts"("project_id");

-- CreateIndex
CREATE INDEX "delivery_receipts_sales_order_id_idx" ON "delivery_receipts"("sales_order_id");

-- CreateIndex
CREATE INDEX "delivery_receipts_warehouse_id_idx" ON "delivery_receipts"("warehouse_id");

-- CreateIndex
CREATE INDEX "delivery_receipts_term_id_idx" ON "delivery_receipts"("term_id");

-- CreateIndex
CREATE INDEX "delivery_receipts_responsibility_center_id_idx" ON "delivery_receipts"("responsibility_center_id");

-- CreateIndex
CREATE UNIQUE INDEX "delivery_receipts_company_branch_transaction_no_key" ON "delivery_receipts"("company_id", "branch_unit_id", "transaction_no");

-- AddForeignKey
ALTER TABLE "cash_vouchers" ADD CONSTRAINT "cash_vouchers_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_vouchers" ADD CONSTRAINT "cash_vouchers_credit_account_id_fkey" FOREIGN KEY ("credit_account_id") REFERENCES "chart_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_vouchers" ADD CONSTRAINT "cash_vouchers_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project_maintenance"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_voucher_details" ADD CONSTRAINT "cash_voucher_details_cv_id_fkey" FOREIGN KEY ("cv_id") REFERENCES "cash_vouchers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_voucher_details" ADD CONSTRAINT "cash_voucher_details_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_voucher_details" ADD CONSTRAINT "cash_voucher_details_disbursement_type_id_fkey" FOREIGN KEY ("disbursement_type_id") REFERENCES "default_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_voucher_details" ADD CONSTRAINT "cash_voucher_details_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "chart_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_voucher_details" ADD CONSTRAINT "cash_voucher_details_responsibility_center_id_fkey" FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_voucher_details" ADD CONSTRAINT "cash_voucher_details_vat_type_id_fkey" FOREIGN KEY ("vat_type_id") REFERENCES "taxes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_voucher_details" ADD CONSTRAINT "cash_voucher_details_atc_id_fkey" FOREIGN KEY ("atc_id") REFERENCES "taxes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_voucher_source_allocations" ADD CONSTRAINT "cash_voucher_source_allocations_cv_detail_fkey" FOREIGN KEY ("cash_voucher_detail_id") REFERENCES "cash_voucher_details"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_voucher_source_allocations" ADD CONSTRAINT "cash_voucher_source_allocations_apv_detail_fkey" FOREIGN KEY ("accounts_payable_voucher_detail_id") REFERENCES "accounts_payable_voucher_details"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disbursement_vouchers" ADD CONSTRAINT "disbursement_vouchers_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disbursement_vouchers" ADD CONSTRAINT "disbursement_vouchers_credit_account_id_fkey" FOREIGN KEY ("credit_account_id") REFERENCES "chart_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disbursement_vouchers" ADD CONSTRAINT "disbursement_vouchers_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project_maintenance"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disbursement_voucher_details" ADD CONSTRAINT "disbursement_voucher_details_dv_id_fkey" FOREIGN KEY ("dv_id") REFERENCES "disbursement_vouchers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disbursement_voucher_details" ADD CONSTRAINT "disbursement_voucher_details_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disbursement_voucher_details" ADD CONSTRAINT "disbursement_voucher_details_disbursement_type_id_fkey" FOREIGN KEY ("disbursement_type_id") REFERENCES "default_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disbursement_voucher_details" ADD CONSTRAINT "disbursement_voucher_details_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "chart_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disbursement_voucher_details" ADD CONSTRAINT "disbursement_voucher_details_responsibility_center_id_fkey" FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disbursement_voucher_details" ADD CONSTRAINT "disbursement_voucher_details_vat_type_id_fkey" FOREIGN KEY ("vat_type_id") REFERENCES "taxes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disbursement_voucher_details" ADD CONSTRAINT "disbursement_voucher_details_atc_id_fkey" FOREIGN KEY ("atc_id") REFERENCES "taxes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disbursement_voucher_source_allocations" ADD CONSTRAINT "disbursement_voucher_source_allocations_dv_detail_fkey" FOREIGN KEY ("disbursement_voucher_detail_id") REFERENCES "disbursement_voucher_details"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disbursement_voucher_source_allocations" ADD CONSTRAINT "disbursement_voucher_source_allocations_apv_detail_fkey" FOREIGN KEY ("accounts_payable_voucher_detail_id") REFERENCES "accounts_payable_voucher_details"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_advances" ADD CONSTRAINT "cash_advances_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_advances" ADD CONSTRAINT "cash_advances_disbursement_type_id_fkey" FOREIGN KEY ("disbursement_type_id") REFERENCES "default_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_advances" ADD CONSTRAINT "cash_advances_disbursement_account_id_fkey" FOREIGN KEY ("disbursement_account_id") REFERENCES "chart_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_advances" ADD CONSTRAINT "cash_advances_responsibility_center_id_fkey" FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_advances" ADD CONSTRAINT "cash_advances_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project_maintenance"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_advance_liquidation_batches" ADD CONSTRAINT "cash_advance_liquidation_batches_cash_advance_id_fkey" FOREIGN KEY ("cash_advance_id") REFERENCES "cash_advances"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_advance_liquidation_lines" ADD CONSTRAINT "cash_advance_liquidation_lines_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "cash_advance_liquidation_batches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_advance_settlement_documents" ADD CONSTRAINT "cash_advance_settlement_documents_cash_advance_id_fkey" FOREIGN KEY ("cash_advance_id") REFERENCES "cash_advances"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_advance_details" ADD CONSTRAINT "cash_advance_details_cash_advance_id_fkey" FOREIGN KEY ("cash_advance_id") REFERENCES "cash_advances"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_advance_details" ADD CONSTRAINT "cash_advance_details_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_advance_details" ADD CONSTRAINT "cash_advance_details_responsibility_center_id_fkey" FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_vouchers" ADD CONSTRAINT "petty_cash_vouchers_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_vouchers" ADD CONSTRAINT "petty_cash_vouchers_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project_maintenance"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_vouchers" ADD CONSTRAINT "petty_cash_vouchers_responsibility_center_id_fkey" FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_voucher_details" ADD CONSTRAINT "petty_cash_voucher_details_pcv_id_fkey" FOREIGN KEY ("pcv_id") REFERENCES "petty_cash_vouchers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_voucher_details" ADD CONSTRAINT "petty_cash_voucher_details_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_voucher_details" ADD CONSTRAINT "petty_cash_voucher_details_responsibility_center_id_fkey" FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_voucher_details" ADD CONSTRAINT "petty_cash_voucher_details_disbursement_type_id_fkey" FOREIGN KEY ("disbursement_type_id") REFERENCES "default_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_voucher_details" ADD CONSTRAINT "petty_cash_voucher_details_disbursement_account_id_fkey" FOREIGN KEY ("disbursement_account_id") REFERENCES "chart_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_voucher_details" ADD CONSTRAINT "petty_cash_voucher_details_vat_type_id_fkey" FOREIGN KEY ("vat_type_id") REFERENCES "taxes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_voucher_details" ADD CONSTRAINT "petty_cash_voucher_details_atc_id_fkey" FOREIGN KEY ("atc_id") REFERENCES "taxes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_replenishments" ADD CONSTRAINT "petty_cash_replenishments_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_replenishments" ADD CONSTRAINT "petty_cash_replenishments_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project_maintenance"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_replenishments" ADD CONSTRAINT "petty_cash_replenishments_responsibility_center_id_fkey" FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_replenishment_details" ADD CONSTRAINT "petty_cash_replenishment_details_replenishment_id_fkey" FOREIGN KEY ("replenishment_id") REFERENCES "petty_cash_replenishments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_replenishment_details" ADD CONSTRAINT "petty_cash_replenishment_details_pcv_id_fkey" FOREIGN KEY ("petty_cash_voucher_id") REFERENCES "petty_cash_vouchers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_replenishment_details" ADD CONSTRAINT "petty_cash_replenishment_details_custodian_party_id_fkey" FOREIGN KEY ("custodian_party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_replenishment_details" ADD CONSTRAINT "petty_cash_replenishment_details_supplier_party_id_fkey" FOREIGN KEY ("supplier_party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_replenishment_details" ADD CONSTRAINT "petty_cash_replenishment_details_disbursement_type_id_fkey" FOREIGN KEY ("disbursement_type_id") REFERENCES "default_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_replenishment_details" ADD CONSTRAINT "petty_cash_replenishment_details_disbursement_account_id_fkey" FOREIGN KEY ("disbursement_account_id") REFERENCES "chart_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_replenishment_details" ADD CONSTRAINT "petty_cash_replenishment_details_responsibility_center_id_fkey" FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_replenishment_details" ADD CONSTRAINT "petty_cash_replenishment_details_vat_type_id_fkey" FOREIGN KEY ("vat_type_id") REFERENCES "taxes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_replenishment_details" ADD CONSTRAINT "petty_cash_replenishment_details_atc_id_fkey" FOREIGN KEY ("atc_id") REFERENCES "taxes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_count_denominations" ADD CONSTRAINT "petty_cash_count_denominations_count_sheet_id_fkey" FOREIGN KEY ("count_sheet_id") REFERENCES "petty_cash_count_sheets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_count_checks" ADD CONSTRAINT "petty_cash_count_checks_count_sheet_id_fkey" FOREIGN KEY ("count_sheet_id") REFERENCES "petty_cash_count_sheets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_count_vouchers" ADD CONSTRAINT "petty_cash_count_vouchers_count_sheet_id_fkey" FOREIGN KEY ("count_sheet_id") REFERENCES "petty_cash_count_sheets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revolving_funds" ADD CONSTRAINT "revolving_funds_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revolving_funds" ADD CONSTRAINT "revolving_funds_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project_maintenance"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revolving_funds" ADD CONSTRAINT "revolving_funds_responsibility_center_id_fkey" FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revolving_fund_details" ADD CONSTRAINT "revolving_fund_details_fund_id_fkey" FOREIGN KEY ("fund_id") REFERENCES "revolving_funds"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revolving_fund_details" ADD CONSTRAINT "revolving_fund_details_disbursement_type_id_fkey" FOREIGN KEY ("disbursement_type_id") REFERENCES "default_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revolving_fund_details" ADD CONSTRAINT "revolving_fund_details_disbursement_account_id_fkey" FOREIGN KEY ("disbursement_account_id") REFERENCES "chart_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revolving_fund_details" ADD CONSTRAINT "revolving_fund_details_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revolving_fund_details" ADD CONSTRAINT "revolving_fund_details_responsibility_center_id_fkey" FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revolving_fund_details" ADD CONSTRAINT "revolving_fund_details_vat_type_id_fkey" FOREIGN KEY ("vat_type_id") REFERENCES "taxes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revolving_fund_details" ADD CONSTRAINT "revolving_fund_details_atc_id_fkey" FOREIGN KEY ("atc_id") REFERENCES "taxes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revolving_fund_replenishments" ADD CONSTRAINT "revolving_fund_replenishments_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revolving_fund_replenishments" ADD CONSTRAINT "revolving_fund_replenishments_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project_maintenance"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revolving_fund_replenishments" ADD CONSTRAINT "revolving_fund_replenishments_responsibility_center_id_fkey" FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revolving_fund_replenishment_details" ADD CONSTRAINT "revolving_fund_replenishment_details_replenishment_id_fkey" FOREIGN KEY ("replenishment_id") REFERENCES "revolving_fund_replenishments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revolving_fund_replenishment_details" ADD CONSTRAINT "revolving_fund_replenishment_details_rf_id_fkey" FOREIGN KEY ("revolving_fund_id") REFERENCES "revolving_funds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revolving_fund_replenishment_details" ADD CONSTRAINT "revolving_fund_replenishment_details_custodian_party_id_fkey" FOREIGN KEY ("custodian_party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revolving_fund_replenishment_details" ADD CONSTRAINT "revolving_fund_replenishment_details_supplier_party_id_fkey" FOREIGN KEY ("supplier_party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revolving_fund_replenishment_details" ADD CONSTRAINT "revolving_fund_replenishment_details_disbursement_type_id_fkey" FOREIGN KEY ("disbursement_type_id") REFERENCES "default_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revolving_fund_replenishment_details" ADD CONSTRAINT "revolving_fund_replenishment_details_disbursement_account__fkey" FOREIGN KEY ("disbursement_account_id") REFERENCES "chart_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revolving_fund_replenishment_details" ADD CONSTRAINT "revolving_fund_replenishment_details_responsibility_center_fkey" FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revolving_fund_replenishment_details" ADD CONSTRAINT "revolving_fund_replenishment_details_vat_type_id_fkey" FOREIGN KEY ("vat_type_id") REFERENCES "taxes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revolving_fund_replenishment_details" ADD CONSTRAINT "revolving_fund_replenishment_details_atc_id_fkey" FOREIGN KEY ("atc_id") REFERENCES "taxes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "requests_for_payment" ADD CONSTRAINT "requests_for_payment_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "requests_for_payment" ADD CONSTRAINT "requests_for_payment_bank_id_fkey" FOREIGN KEY ("bank_id") REFERENCES "bank_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "requests_for_payment" ADD CONSTRAINT "requests_for_payment_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project_maintenance"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "requests_for_payment" ADD CONSTRAINT "requests_for_payment_responsibility_center_id_fkey" FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_for_payment_details" ADD CONSTRAINT "request_for_payment_details_request_for_payment_id_fkey" FOREIGN KEY ("request_for_payment_id") REFERENCES "requests_for_payment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_for_payment_details" ADD CONSTRAINT "request_for_payment_details_responsibility_center_id_fkey" FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_invoices" ADD CONSTRAINT "billing_invoices_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_invoices" ADD CONSTRAINT "billing_invoices_term_id_fkey" FOREIGN KEY ("term_id") REFERENCES "terms"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_invoices" ADD CONSTRAINT "billing_invoices_receivable_account_id_fkey" FOREIGN KEY ("receivable_account_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_invoice_details" ADD CONSTRAINT "billing_invoice_details_billing_invoice_id_fkey" FOREIGN KEY ("billing_invoice_id") REFERENCES "billing_invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_invoice_details" ADD CONSTRAINT "billing_invoice_details_responsibility_center_id_fkey" FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billings" ADD CONSTRAINT "billings_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billings" ADD CONSTRAINT "billings_term_id_fkey" FOREIGN KEY ("term_id") REFERENCES "terms"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billings" ADD CONSTRAINT "billings_receivable_account_id_fkey" FOREIGN KEY ("receivable_account_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billings" ADD CONSTRAINT "billings_responsibility_center_id_fkey" FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_details" ADD CONSTRAINT "billing_details_billing_id_fkey" FOREIGN KEY ("billing_id") REFERENCES "billings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_details" ADD CONSTRAINT "billing_details_responsibility_center_id_fkey" FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_statements" ADD CONSTRAINT "billing_statements_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_statements" ADD CONSTRAINT "billing_statements_term_id_fkey" FOREIGN KEY ("term_id") REFERENCES "terms"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_statements" ADD CONSTRAINT "billing_statements_receivable_account_id_fkey" FOREIGN KEY ("receivable_account_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_statement_details" ADD CONSTRAINT "billing_statement_details_billing_statement_id_fkey" FOREIGN KEY ("billing_statement_id") REFERENCES "billing_statements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_statement_details" ADD CONSTRAINT "billing_statement_details_responsibility_center_id_fkey" FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entry_detail" ADD CONSTRAINT "journal_entry_detail_company_id_jeno_fkey" FOREIGN KEY ("company_id", "jeno") REFERENCES "journal_entry_header"("company_id", "jeno") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entry_detail" ADD CONSTRAINT "journal_entry_detail_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entry_detail" ADD CONSTRAINT "journal_entry_detail_responsibility_center_id_fkey" FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_attribute_values" ADD CONSTRAINT "item_attribute_values_attribute_id_fkey" FOREIGN KEY ("attribute_id") REFERENCES "item_attributes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_categories" ADD CONSTRAINT "item_categories_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "item_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_categories" ADD CONSTRAINT "item_categories_inventory_account_id_fkey" FOREIGN KEY ("inventory_account_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_categories" ADD CONSTRAINT "item_categories_sales_account_id_fkey" FOREIGN KEY ("sales_account_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_categories" ADD CONSTRAINT "item_categories_cost_of_sales_account_id_fkey" FOREIGN KEY ("cost_of_sales_account_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_categories" ADD CONSTRAINT "item_categories_expense_account_id_fkey" FOREIGN KEY ("expense_account_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "warehouse_branches" ADD CONSTRAINT "warehouse_branches_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "warehouse_access" ADD CONSTRAINT "warehouse_access_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_basic_info" ADD CONSTRAINT "item_basic_info_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "item_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_basic_info" ADD CONSTRAINT "item_basic_info_unit_of_measurement_id_fkey" FOREIGN KEY ("unit_of_measurement_id") REFERENCES "unit_of_measurements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_basic_info" ADD CONSTRAINT "item_basic_info_responsibility_center_id_fkey" FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_pricing" ADD CONSTRAINT "item_pricing_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "item_basic_info"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approver_setup_users" ADD CONSTRAINT "approver_setup_users_approver_setup_id_fkey" FOREIGN KEY ("approver_setup_id") REFERENCES "approver_setups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_rules" ADD CONSTRAINT "approval_rules_approver_setup_id_fkey" FOREIGN KEY ("approver_setup_id") REFERENCES "approver_setups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_transactions" ADD CONSTRAINT "approval_transactions_rule_id_fkey" FOREIGN KEY ("rule_id") REFERENCES "approval_rules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_transaction_approvers" ADD CONSTRAINT "approval_transaction_approvers_transaction_id_fkey" FOREIGN KEY ("transaction_id") REFERENCES "approval_transactions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "form_signatory_rows" ADD CONSTRAINT "form_signatory_rows_setup_id_fkey" FOREIGN KEY ("setup_id") REFERENCES "form_signatory_setups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chart_accounts" ADD CONSTRAINT "chart_accounts_parent_account_id_fkey" FOREIGN KEY ("parent_account_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_account_mappings" ADD CONSTRAINT "company_account_mappings_chart_account_id_fkey" FOREIGN KEY ("chart_account_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "default_accounts" ADD CONSTRAINT "default_accounts_expense_coa_id_fkey" FOREIGN KEY ("expense_coa_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "default_accounts" ADD CONSTRAINT "default_accounts_revenue_coa_id_fkey" FOREIGN KEY ("revenue_coa_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "default_accounts" ADD CONSTRAINT "default_accounts_asset_coa_id_fkey" FOREIGN KEY ("asset_coa_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "default_accounts" ADD CONSTRAINT "default_accounts_accumulated_depreciation_coa_id_fkey" FOREIGN KEY ("accumulated_depreciation_coa_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_accounts" ADD CONSTRAINT "bank_accounts_coa_id_fkey" FOREIGN KEY ("coa_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "services_maintenance" ADD CONSTRAINT "services_maintenance_revenue_coa_id_fkey" FOREIGN KEY ("revenue_coa_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discounts" ADD CONSTRAINT "discounts_chart_account_id_fkey" FOREIGN KEY ("chart_account_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "responsibility_centers" ADD CONSTRAINT "responsibility_centers_type_id_fkey" FOREIGN KEY ("type_id") REFERENCES "responsibility_center_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "responsibility_centers" ADD CONSTRAINT "responsibility_centers_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "responsibility_centers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "responsibility_center_types" ADD CONSTRAINT "responsibility_center_types_classification_id_fkey" FOREIGN KEY ("classification_id") REFERENCES "responsibility_center_classifications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parties" ADD CONSTRAINT "parties_party_entity_type_id_fkey" FOREIGN KEY ("party_entity_type_id") REFERENCES "party_entity_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parties" ADD CONSTRAINT "parties_term_id_fkey" FOREIGN KEY ("term_id") REFERENCES "terms"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parties" ADD CONSTRAINT "parties_default_responsibility_center_id_fkey" FOREIGN KEY ("default_responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parties" ADD CONSTRAINT "parties_default_payment_type_id_fkey" FOREIGN KEY ("default_payment_type_id") REFERENCES "payment_types"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parties" ADD CONSTRAINT "parties_default_bank_account_id_fkey" FOREIGN KEY ("default_bank_account_id") REFERENCES "bank_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parties" ADD CONSTRAINT "parties_default_receivable_account_id_fkey" FOREIGN KEY ("default_receivable_account_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parties" ADD CONSTRAINT "parties_customer_advance_account_id_fkey" FOREIGN KEY ("customer_advance_account_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parties" ADD CONSTRAINT "parties_default_payable_account_id_fkey" FOREIGN KEY ("default_payable_account_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parties" ADD CONSTRAINT "parties_vendor_advance_account_id_fkey" FOREIGN KEY ("vendor_advance_account_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parties" ADD CONSTRAINT "parties_employee_advance_account_id_fkey" FOREIGN KEY ("employee_advance_account_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parties" ADD CONSTRAINT "parties_employee_advance_disbursement_type_id_fkey" FOREIGN KEY ("employee_advance_disbursement_type_id") REFERENCES "default_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parties" ADD CONSTRAINT "parties_employee_payable_account_id_fkey" FOREIGN KEY ("employee_payable_account_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "party_addresses" ADD CONSTRAINT "party_addresses_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tax_posting_rules" ADD CONSTRAINT "tax_posting_rules_tax_id_fkey" FOREIGN KEY ("tax_id") REFERENCES "taxes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_request" ADD CONSTRAINT "purchase_request_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_request" ADD CONSTRAINT "purchase_request_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project_maintenance"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_request_entries" ADD CONSTRAINT "purchase_request_entries_purchase_request_id_fkey" FOREIGN KEY ("purchase_request_id") REFERENCES "purchase_request"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_request_entries" ADD CONSTRAINT "purchase_request_entries_responsibility_center_id_fkey" FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_request_entries" ADD CONSTRAINT "purchase_request_entries_service_maintenance_id_fkey" FOREIGN KEY ("service_maintenance_id") REFERENCES "services_maintenance"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_order" ADD CONSTRAINT "purchase_order_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_order" ADD CONSTRAINT "purchase_order_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project_maintenance"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_order" ADD CONSTRAINT "purchase_order_term_id_fkey" FOREIGN KEY ("term_id") REFERENCES "terms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_order" ADD CONSTRAINT "purchase_order_purchase_request_id_fkey" FOREIGN KEY ("purchase_request_id") REFERENCES "purchase_request"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_order_entries" ADD CONSTRAINT "purchase_order_entries_purchase_order_id_fkey" FOREIGN KEY ("purchase_order_id") REFERENCES "purchase_order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_order_entries" ADD CONSTRAINT "purchase_order_entries_purchase_request_entry_id_fkey" FOREIGN KEY ("purchase_request_entry_id") REFERENCES "purchase_request_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_order_entries" ADD CONSTRAINT "purchase_order_entries_responsibility_center_id_fkey" FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_order_entries" ADD CONSTRAINT "purchase_order_entries_service_maintenance_id_fkey" FOREIGN KEY ("service_maintenance_id") REFERENCES "services_maintenance"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounts_payable_vouchers" ADD CONSTRAINT "accounts_payable_vouchers_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounts_payable_vouchers" ADD CONSTRAINT "accounts_payable_vouchers_term_id_fkey" FOREIGN KEY ("term_id") REFERENCES "terms"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounts_payable_vouchers" ADD CONSTRAINT "accounts_payable_vouchers_credit_account_id_fkey" FOREIGN KEY ("credit_account_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounts_payable_vouchers" ADD CONSTRAINT "accounts_payable_vouchers_responsibility_center_id_fkey" FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounts_payable_voucher_details" ADD CONSTRAINT "accounts_payable_voucher_details_apv_id_fkey" FOREIGN KEY ("apv_id") REFERENCES "accounts_payable_vouchers"("apv_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounts_payable_voucher_details" ADD CONSTRAINT "accounts_payable_voucher_details_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounts_payable_voucher_details" ADD CONSTRAINT "accounts_payable_voucher_details_expense_account_id_fkey" FOREIGN KEY ("expense_account_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounts_payable_voucher_details" ADD CONSTRAINT "accounts_payable_voucher_details_responsibility_center_id_fkey" FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "advances_to_suppliers" ADD CONSTRAINT "advances_to_suppliers_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "advances_to_suppliers" ADD CONSTRAINT "advances_to_suppliers_disbursement_type_id_fkey" FOREIGN KEY ("disbursement_type_id") REFERENCES "default_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "advances_to_suppliers" ADD CONSTRAINT "advances_to_suppliers_disbursement_account_id_fkey" FOREIGN KEY ("disbursement_account_id") REFERENCES "chart_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "advances_to_suppliers" ADD CONSTRAINT "advances_to_suppliers_responsibility_center_id_fkey" FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "advances_to_suppliers" ADD CONSTRAINT "advances_to_suppliers_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project_maintenance"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_suppliers" ADD CONSTRAINT "item_suppliers_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "item_basic_info"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_suppliers" ADD CONSTRAINT "item_suppliers_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "parties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_memos" ADD CONSTRAINT "credit_memos_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_memos" ADD CONSTRAINT "credit_memos_responsibility_center_id_fkey" FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_memos" ADD CONSTRAINT "credit_memos_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project_maintenance"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "debit_memos" ADD CONSTRAINT "debit_memos_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "debit_memos" ADD CONSTRAINT "debit_memos_responsibility_center_id_fkey" FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "debit_memos" ADD CONSTRAINT "debit_memos_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project_maintenance"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_invoices" ADD CONSTRAINT "service_invoices_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_invoices" ADD CONSTRAINT "service_invoices_term_id_fkey" FOREIGN KEY ("term_id") REFERENCES "terms"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_invoices" ADD CONSTRAINT "service_invoices_receivable_account_id_fkey" FOREIGN KEY ("receivable_account_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_invoice_details" ADD CONSTRAINT "service_invoice_details_service_invoice_id_fkey" FOREIGN KEY ("service_invoice_id") REFERENCES "service_invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_invoice_details" ADD CONSTRAINT "service_invoice_details_responsibility_center_id_fkey" FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "official_receipts" ADD CONSTRAINT "official_receipts_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "official_receipts" ADD CONSTRAINT "official_receipts_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payment_types"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "official_receipts" ADD CONSTRAINT "official_receipts_receivable_account_id_fkey" FOREIGN KEY ("receivable_account_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "official_receipt_details" ADD CONSTRAINT "official_receipt_details_official_receipt_id_fkey" FOREIGN KEY ("official_receipt_id") REFERENCES "official_receipts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "official_receipt_details" ADD CONSTRAINT "official_receipt_details_responsibility_center_id_fkey" FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collection_receipts" ADD CONSTRAINT "collection_receipts_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collection_receipts" ADD CONSTRAINT "collection_receipts_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payment_types"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collection_receipts" ADD CONSTRAINT "collection_receipts_receivable_account_id_fkey" FOREIGN KEY ("receivable_account_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collection_receipt_details" ADD CONSTRAINT "collection_receipt_details_collection_receipt_id_fkey" FOREIGN KEY ("collection_receipt_id") REFERENCES "collection_receipts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collection_receipt_details" ADD CONSTRAINT "collection_receipt_details_responsibility_center_id_fkey" FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acknowledgement_receipts" ADD CONSTRAINT "acknowledgement_receipts_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acknowledgement_receipts" ADD CONSTRAINT "acknowledgement_receipts_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payment_types"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acknowledgement_receipts" ADD CONSTRAINT "acknowledgement_receipts_receivable_account_id_fkey" FOREIGN KEY ("receivable_account_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acknowledgement_receipt_details" ADD CONSTRAINT "acknowledgement_receipt_details_acknowledgement_receipt_id_fkey" FOREIGN KEY ("acknowledgement_receipt_id") REFERENCES "acknowledgement_receipts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acknowledgement_receipt_details" ADD CONSTRAINT "acknowledgement_receipt_details_responsibility_center_id_fkey" FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "provisional_receipts" ADD CONSTRAINT "provisional_receipts_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "provisional_receipts" ADD CONSTRAINT "provisional_receipts_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payment_types"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "provisional_receipts" ADD CONSTRAINT "provisional_receipts_receivable_account_id_fkey" FOREIGN KEY ("receivable_account_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "provisional_receipt_details" ADD CONSTRAINT "provisional_receipt_details_provisional_receipt_id_fkey" FOREIGN KEY ("provisional_receipt_id") REFERENCES "provisional_receipts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "provisional_receipt_details" ADD CONSTRAINT "provisional_receipt_details_responsibility_center_id_fkey" FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_party_address_id_fkey" FOREIGN KEY ("party_address_id") REFERENCES "party_addresses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project_maintenance"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_term_id_fkey" FOREIGN KEY ("term_id") REFERENCES "terms"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_responsibility_center_id_fkey" FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_invoice_delivery_receipts" ADD CONSTRAINT "sales_invoice_delivery_receipts_sales_invoice_id_fkey" FOREIGN KEY ("sales_invoice_id") REFERENCES "sales_invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_invoice_delivery_receipts" ADD CONSTRAINT "sales_invoice_delivery_receipts_delivery_receipt_id_fkey" FOREIGN KEY ("delivery_receipt_id") REFERENCES "delivery_receipts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_quotation_entries" ADD CONSTRAINT "sales_quotation_entries_sales_quotation_id_fkey" FOREIGN KEY ("sales_quotation_id") REFERENCES "sales_quotations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_quotation_entries" ADD CONSTRAINT "sales_quotation_entries_discount_maintenance_id_fkey" FOREIGN KEY ("discount_maintenance_id") REFERENCES "discounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_order_entries" ADD CONSTRAINT "sales_order_entries_sales_order_id_fkey" FOREIGN KEY ("sales_order_id") REFERENCES "sales_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_order_entries" ADD CONSTRAINT "sales_order_entries_discount_maintenance_id_fkey" FOREIGN KEY ("discount_maintenance_id") REFERENCES "discounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_receipts" ADD CONSTRAINT "delivery_receipts_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_receipts" ADD CONSTRAINT "delivery_receipts_party_address_id_fkey" FOREIGN KEY ("party_address_id") REFERENCES "party_addresses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_receipts" ADD CONSTRAINT "delivery_receipts_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project_maintenance"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_receipts" ADD CONSTRAINT "delivery_receipts_sales_order_id_fkey" FOREIGN KEY ("sales_order_id") REFERENCES "sales_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_receipts" ADD CONSTRAINT "delivery_receipts_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_receipts" ADD CONSTRAINT "delivery_receipts_term_id_fkey" FOREIGN KEY ("term_id") REFERENCES "terms"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_receipts" ADD CONSTRAINT "delivery_receipts_responsibility_center_id_fkey" FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

