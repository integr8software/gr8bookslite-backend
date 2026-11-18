CREATE TYPE "BankDepositStatus" AS ENUM ('DRAFT', 'POSTED', 'CANCELLED');
CREATE TYPE "BankDepositSourceType" AS ENUM ('OFFICIAL_RECEIPT', 'COLLECTION_RECEIPT', 'ACKNOWLEDGEMENT_RECEIPT', 'PROVISIONAL_RECEIPT');

CREATE TABLE "bank_deposits" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "bank_account_id" BIGINT NOT NULL,
    "transaction_no" VARCHAR(80) NOT NULL,
    "deposit_date" DATE NOT NULL,
    "currency_code" VARCHAR(10) NOT NULL,
    "deposit_slip_no" VARCHAR(120),
    "remarks" VARCHAR(500),
    "total_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "status" "BankDepositStatus" NOT NULL DEFAULT 'DRAFT',
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "posted_by_user_id" INTEGER,
    "posted_at" TIMESTAMP(3),
    "cancelled_by_user_id" INTEGER,
    "cancelled_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "bank_deposits_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "bank_deposit_details" (
    "id" BIGSERIAL NOT NULL,
    "bank_deposit_id" BIGINT NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "line_number" INTEGER NOT NULL,
    "source_type" "BankDepositSourceType" NOT NULL,
    "source_detail_id" BIGINT NOT NULL,
    "source_transaction_id" BIGINT NOT NULL,
    "source_transaction_no" VARCHAR(80) NOT NULL,
    "source_document_date" DATE NOT NULL,
    "party_name" VARCHAR(255) NOT NULL,
    "payment_method" VARCHAR(80) NOT NULL,
    "check_no" VARCHAR(120),
    "amount" DECIMAL(18,2) NOT NULL,
    "currency_code" VARCHAR(10) NOT NULL,
    CONSTRAINT "bank_deposit_details_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "bank_deposits_company_branch_transaction_no_key" ON "bank_deposits"("company_id", "branch_unit_id", "transaction_no");
CREATE INDEX "bank_deposits_company_branch_status_idx" ON "bank_deposits"("company_id", "branch_unit_id", "status");
CREATE INDEX "bank_deposits_company_deposit_date_idx" ON "bank_deposits"("company_id", "deposit_date");
CREATE INDEX "bank_deposits_bank_account_idx" ON "bank_deposits"("bank_account_id");
CREATE UNIQUE INDEX "bank_deposit_details_deposit_line_key" ON "bank_deposit_details"("bank_deposit_id", "line_number");
CREATE INDEX "bank_deposit_details_source_idx" ON "bank_deposit_details"("company_id", "branch_unit_id", "source_type", "source_detail_id");
CREATE INDEX "bank_deposit_details_source_transaction_idx" ON "bank_deposit_details"("source_transaction_id");

ALTER TABLE "bank_deposits" ADD CONSTRAINT "bank_deposits_bank_account_id_fkey" FOREIGN KEY ("bank_account_id") REFERENCES "bank_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bank_deposit_details" ADD CONSTRAINT "bank_deposit_details_bank_deposit_id_fkey" FOREIGN KEY ("bank_deposit_id") REFERENCES "bank_deposits"("id") ON DELETE CASCADE ON UPDATE CASCADE;
