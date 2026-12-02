-- Existing Fund opening (decision 2026-12-01): an approved opening position (cutoff, allocation, actual cash and
-- outstanding historical vouchers) activates a fund that was already operating before setup, without a payment or
-- journal. Additive only: no backfill and no inferred fund links.
CREATE TYPE "FundOpeningStatus" AS ENUM ('DRAFT', 'FOR_APPROVAL', 'APPROVED', 'DISAPPROVED', 'CANCELLED');
CREATE TYPE "FundOpeningItemSource" AS ENUM ('APP_VOUCHER', 'EXTERNAL');

CREATE TABLE "fund_openings" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "fund_id" BIGINT NOT NULL,
    "transaction_no" VARCHAR(100) NOT NULL,
    "opening_cutoff_at" TIMESTAMPTZ(3) NOT NULL,
    "currency_code" VARCHAR(10) NOT NULL,
    "authorized_amount" DECIMAL(18,2) NOT NULL,
    "cash_amount" DECIMAL(18,2) NOT NULL,
    "outstanding_amount" DECIMAL(18,2) NOT NULL,
    "status" "FundOpeningStatus" NOT NULL DEFAULT 'DRAFT',
    "remarks" VARCHAR(500),
    "attachments" JSONB NOT NULL DEFAULT '[]',
    "submitted_by_user_id" INTEGER,
    "submitted_at" TIMESTAMPTZ(3),
    "approved_by_user_id" INTEGER,
    "approved_at" TIMESTAMPTZ(3),
    "disapproved_by_user_id" INTEGER,
    "disapproved_at" TIMESTAMPTZ(3),
    "cancelled_by_user_id" INTEGER,
    "cancelled_at" TIMESTAMPTZ(3),
    "cancel_reason" VARCHAR(500),
    "created_by_user_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by_user_id" INTEGER,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "fund_openings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "fund_opening_items" (
    "id" BIGSERIAL NOT NULL,
    "opening_id" BIGINT NOT NULL,
    "company_id" INTEGER NOT NULL,
    "line_number" INTEGER NOT NULL,
    "source_type" "FundOpeningItemSource" NOT NULL,
    "petty_cash_voucher_id" BIGINT,
    "revolving_fund_id" BIGINT,
    "external_reference_no" VARCHAR(80),
    "voucher_date" DATE NOT NULL,
    "supplier_name" VARCHAR(255) NOT NULL,
    "description" VARCHAR(500),
    "gross_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "vat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "atc_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "net_payable_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "remaining_amount" DECIMAL(18,2) NOT NULL,
    "attachments" JSONB NOT NULL DEFAULT '[]',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "fund_opening_items_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "petty_cash_vouchers"
    ADD COLUMN "opening_source" "FundOpeningItemSource",
    ADD COLUMN "fund_opening_id" BIGINT,
    ADD COLUMN "external_reference_no" VARCHAR(80);

ALTER TABLE "revolving_funds"
    ADD COLUMN "opening_source" "FundOpeningItemSource",
    ADD COLUMN "fund_opening_id" BIGINT,
    ADD COLUMN "external_reference_no" VARCHAR(80);

CREATE UNIQUE INDEX "fund_openings_company_transaction_no_key" ON "fund_openings"("company_id", "transaction_no");
CREATE INDEX "fund_openings_fund_status_idx" ON "fund_openings"("fund_id", "status");
-- Backstop for the service rule: at most one live opening per fund (Prisma cannot express a partial unique index).
CREATE UNIQUE INDEX "fund_openings_one_live_per_fund_key" ON "fund_openings"("fund_id") WHERE "status" IN ('DRAFT', 'FOR_APPROVAL', 'APPROVED');
CREATE UNIQUE INDEX "fund_opening_items_opening_line_key" ON "fund_opening_items"("opening_id", "line_number");
CREATE INDEX "fund_opening_items_pcv_idx" ON "fund_opening_items"("petty_cash_voucher_id");
CREATE INDEX "fund_opening_items_rf_idx" ON "fund_opening_items"("revolving_fund_id");
CREATE INDEX "fund_opening_items_company_external_ref_idx" ON "fund_opening_items"("company_id", "external_reference_no");

ALTER TABLE "fund_openings"
    ADD CONSTRAINT "fund_openings_fund_id_fkey" FOREIGN KEY ("fund_id") REFERENCES "funds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fund_opening_items"
    ADD CONSTRAINT "fund_opening_items_opening_id_fkey" FOREIGN KEY ("opening_id") REFERENCES "fund_openings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "fund_opening_items"
    ADD CONSTRAINT "fund_opening_items_petty_cash_voucher_id_fkey" FOREIGN KEY ("petty_cash_voucher_id") REFERENCES "petty_cash_vouchers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fund_opening_items"
    ADD CONSTRAINT "fund_opening_items_revolving_fund_id_fkey" FOREIGN KEY ("revolving_fund_id") REFERENCES "revolving_funds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "petty_cash_vouchers"
    ADD CONSTRAINT "petty_cash_vouchers_fund_opening_fkey" FOREIGN KEY ("fund_opening_id") REFERENCES "fund_openings"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "revolving_funds"
    ADD CONSTRAINT "revolving_funds_fund_opening_fkey" FOREIGN KEY ("fund_opening_id") REFERENCES "fund_openings"("id") ON DELETE SET NULL ON UPDATE CASCADE;
