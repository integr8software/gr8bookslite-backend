CREATE TYPE "BankDepositStatus" AS ENUM ('DRAFT', 'POSTED', 'CANCELLED');

CREATE TABLE "bank_deposits" (
  "id" BIGSERIAL PRIMARY KEY,
  "company_id" INTEGER NOT NULL,
  "branch_unit_id" INTEGER NOT NULL,
  "deposit_no" VARCHAR(80) NOT NULL,
  "deposit_date" DATE NOT NULL,
  "bank_account_id" BIGINT NOT NULL REFERENCES "bank_accounts"("id") ON DELETE RESTRICT,
  "deposit_slip_no" VARCHAR(120),
  "currency_code" VARCHAR(10) NOT NULL,
  "exchange_rate" DECIMAL(18,6) NOT NULL,
  "total_amount" DECIMAL(18,2) NOT NULL,
  "remarks" VARCHAR(500),
  "status" "BankDepositStatus" NOT NULL DEFAULT 'DRAFT',
  "created_by_user_id" INTEGER,
  "posted_by_user_id" INTEGER,
  "posted_at" TIMESTAMP(3),
  "cancelled_by_user_id" INTEGER,
  "cancelled_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "bank_deposits_company_branch_no_key" UNIQUE ("company_id", "branch_unit_id", "deposit_no")
);
CREATE INDEX "bank_deposits_company_id_branch_unit_id_status_idx" ON "bank_deposits"("company_id", "branch_unit_id", "status");

CREATE TABLE "bank_deposit_items" (
  "id" BIGSERIAL PRIMARY KEY,
  "bank_deposit_id" BIGINT NOT NULL REFERENCES "bank_deposits"("id") ON DELETE RESTRICT,
  "company_id" INTEGER NOT NULL,
  "branch_unit_id" INTEGER NOT NULL,
  "source_type" VARCHAR(20) NOT NULL,
  "source_id" BIGINT NOT NULL,
  "source_no" VARCHAR(120) NOT NULL,
  "source_account_id" BIGINT NOT NULL REFERENCES "chart_accounts"("id") ON DELETE RESTRICT,
  "amount" DECIMAL(18,2) NOT NULL,
  "released_at" TIMESTAMP(3),
  CONSTRAINT "bank_deposit_items_source_type_check" CHECK ("source_type" IN ('OR', 'CR'))
);
CREATE INDEX "bank_deposit_items_company_id_branch_unit_id_source_type_source_id_idx" ON "bank_deposit_items"("company_id", "branch_unit_id", "source_type", "source_id");
CREATE INDEX "bank_deposit_items_bank_deposit_id_idx" ON "bank_deposit_items"("bank_deposit_id");
CREATE UNIQUE INDEX "bank_deposit_items_active_source_key" ON "bank_deposit_items"("company_id", "source_type", "source_id") WHERE "released_at" IS NULL;
