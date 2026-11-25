-- CreateEnum
CREATE TYPE "PurchaseJournalStatus" AS ENUM ('DRAFT', 'FOR_APPROVAL', 'POSTED', 'DISAPPROVED', 'CANCELLED');

-- CreateTable
CREATE TABLE "purchase_journals" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "party_id" BIGINT NOT NULL,
    "responsibility_center_id" BIGINT,
    "trans_no" VARCHAR(80) NOT NULL,
    "journal_date" DATE NOT NULL,
    "posting_date" DATE,
    "party_code_snapshot" VARCHAR(80) NOT NULL,
    "party_name_snapshot" VARCHAR(255) NOT NULL,
    "supplier_address" VARCHAR(500),
    "supplier_tin" VARCHAR(40),
    "invoice_no" VARCHAR(80),
    "invoice_date" DATE,
    "reference_no" VARCHAR(80),
    "terms" VARCHAR(40),
    "due_date" DATE,
    "currency_code" VARCHAR(10) NOT NULL DEFAULT 'PHP',
    "exchange_rate" DECIMAL(18,6) NOT NULL DEFAULT 1,
    "rc_name_snapshot" VARCHAR(150),
    "total_debit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_credit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "remarks" VARCHAR(500),
    "status" "PurchaseJournalStatus" NOT NULL DEFAULT 'DRAFT',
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

    CONSTRAINT "purchase_journals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_journal_details" (
    "id" BIGSERIAL NOT NULL,
    "purchase_journal_id" BIGINT NOT NULL,
    "company_id" INTEGER NOT NULL,
    "line_number" INTEGER NOT NULL,
    "account_id" BIGINT,
    "account_code_snapshot" VARCHAR(20) NOT NULL,
    "account_title_snapshot" VARCHAR(250) NOT NULL,
    "debit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "credit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "party_id" BIGINT,
    "party_code_snapshot" VARCHAR(80),
    "party_name_snapshot" VARCHAR(255),
    "vat_type" VARCHAR(80),
    "atc_code" VARCHAR(80),
    "responsibility_center_id" BIGINT,
    "responsibility_center_snapshot" VARCHAR(150),
    "particulars" VARCHAR(500),
    "ref_no" VARCHAR(120),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "purchase_journal_details_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "purchase_journals_company_branch_status_idx" ON "purchase_journals"("company_id", "branch_unit_id", "status");

-- CreateIndex
CREATE INDEX "purchase_journals_company_journal_date_idx" ON "purchase_journals"("company_id", "journal_date");

-- CreateIndex
CREATE INDEX "purchase_journals_party_id_idx" ON "purchase_journals"("party_id");

-- CreateIndex
CREATE INDEX "purchase_journals_rc_id_idx" ON "purchase_journals"("responsibility_center_id");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_journals_company_branch_trans_no_key" ON "purchase_journals"("company_id", "branch_unit_id", "trans_no");

-- CreateIndex
CREATE INDEX "purchase_journal_details_company_idx" ON "purchase_journal_details"("company_id");

-- CreateIndex
CREATE INDEX "purchase_journal_details_account_id_idx" ON "purchase_journal_details"("account_id");

-- CreateIndex
CREATE INDEX "purchase_journal_details_party_id_idx" ON "purchase_journal_details"("party_id");

-- CreateIndex
CREATE INDEX "purchase_journal_details_rc_id_idx" ON "purchase_journal_details"("responsibility_center_id");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_journal_details_journal_line_key" ON "purchase_journal_details"("purchase_journal_id", "line_number");

-- AddForeignKey
ALTER TABLE "purchase_journals" ADD CONSTRAINT "purchase_journals_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_journals" ADD CONSTRAINT "purchase_journals_responsibility_center_id_fkey" FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_journal_details" ADD CONSTRAINT "purchase_journal_details_purchase_journal_id_fkey" FOREIGN KEY ("purchase_journal_id") REFERENCES "purchase_journals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_journal_details" ADD CONSTRAINT "purchase_journal_details_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_journal_details" ADD CONSTRAINT "purchase_journal_details_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_journal_details" ADD CONSTRAINT "purchase_journal_details_responsibility_center_id_fkey" FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
