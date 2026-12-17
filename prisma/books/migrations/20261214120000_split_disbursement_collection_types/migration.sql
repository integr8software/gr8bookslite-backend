CREATE TABLE "disbursement_types" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "name" VARCHAR(250) NOT NULL,
    "description" VARCHAR(500),
    "status" "ChartAccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "account_setup_mode" "ServiceAccountSetupMode" NOT NULL DEFAULT 'AUTO',
    "expense_coa_id" BIGINT,
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3),
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "disbursement_types_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "collection_types" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "name" VARCHAR(250) NOT NULL,
    "description" VARCHAR(500),
    "status" "ChartAccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "account_setup_mode" "ServiceAccountSetupMode" NOT NULL DEFAULT 'AUTO',
    "revenue_coa_id" BIGINT,
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3),
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "collection_types_pkey" PRIMARY KEY ("id")
);

INSERT INTO "disbursement_types" ("id", "company_id", "name", "description", "status", "account_setup_mode", "expense_coa_id", "created_by_user_id", "updated_by_user_id", "created_at", "updated_at", "deleted_at")
SELECT "id", "company_id", "name", "description", "status", "account_setup_mode", "expense_coa_id", "created_by_user_id", "updated_by_user_id", "created_at", "updated_at", "deleted_at"
FROM "default_accounts" WHERE "type" = 'EXPENSE';

INSERT INTO "collection_types" ("id", "company_id", "name", "description", "status", "account_setup_mode", "revenue_coa_id", "created_by_user_id", "updated_by_user_id", "created_at", "updated_at", "deleted_at")
SELECT "id", "company_id", "name", "description", "status", "account_setup_mode", "revenue_coa_id", "created_by_user_id", "updated_by_user_id", "created_at", "updated_at", "deleted_at"
FROM "default_accounts" WHERE "type" = 'COLLECTION';

SELECT setval(pg_get_serial_sequence('"disbursement_types"', 'id'), COALESCE((SELECT max("id") FROM "disbursement_types"), 0) + 1, false);
SELECT setval(pg_get_serial_sequence('"collection_types"', 'id'), COALESCE((SELECT max("id") FROM "collection_types"), 0) + 1, false);

CREATE INDEX "disbursement_types_company_status_idx" ON "disbursement_types"("company_id", "status");
CREATE INDEX "disbursement_types_expense_coa_id_idx" ON "disbursement_types"("expense_coa_id");
CREATE UNIQUE INDEX "disbursement_types_company_name_key" ON "disbursement_types"("company_id", "name");
CREATE INDEX "collection_types_company_status_idx" ON "collection_types"("company_id", "status");
CREATE INDEX "collection_types_revenue_coa_id_idx" ON "collection_types"("revenue_coa_id");
CREATE UNIQUE INDEX "collection_types_company_name_key" ON "collection_types"("company_id", "name");

ALTER TABLE "journal_voucher_details" ADD COLUMN "disbursement_type_id" BIGINT, ADD COLUMN "collection_type_id" BIGINT;
UPDATE "journal_voucher_details" j SET "disbursement_type_id" = j."default_account_id" FROM "disbursement_types" d WHERE d."id" = j."default_account_id";
UPDATE "journal_voucher_details" j SET "collection_type_id" = j."default_account_id" FROM "collection_types" c WHERE c."id" = j."default_account_id";
ALTER TABLE "journal_voucher_details" DROP CONSTRAINT "journal_voucher_details_default_account_id_fkey";
DROP INDEX "journal_voucher_details_default_account_id_idx";
ALTER TABLE "journal_voucher_details" DROP COLUMN "default_account_id";
ALTER TABLE "journal_voucher_details" ADD CONSTRAINT "journal_voucher_details_one_maintenance_type_check" CHECK ("disbursement_type_id" IS NULL OR "collection_type_id" IS NULL);
CREATE INDEX "journal_voucher_details_disbursement_type_id_idx" ON "journal_voucher_details"("disbursement_type_id");
CREATE INDEX "journal_voucher_details_collection_type_id_idx" ON "journal_voucher_details"("collection_type_id");

ALTER TABLE "cash_voucher_details" DROP CONSTRAINT "cash_voucher_details_disbursement_type_id_fkey";
ALTER TABLE "disbursement_voucher_details" DROP CONSTRAINT "disbursement_voucher_details_disbursement_type_id_fkey";
ALTER TABLE "cash_advances" DROP CONSTRAINT "cash_advances_disbursement_type_id_fkey";
ALTER TABLE "petty_cash_voucher_details" DROP CONSTRAINT "petty_cash_voucher_details_disbursement_type_id_fkey";
ALTER TABLE "petty_cash_replenishment_details" DROP CONSTRAINT "petty_cash_replenishment_details_disbursement_type_id_fkey";
ALTER TABLE "revolving_fund_details" DROP CONSTRAINT "revolving_fund_details_disbursement_type_id_fkey";
ALTER TABLE "revolving_fund_replenishment_details" DROP CONSTRAINT "revolving_fund_replenishment_details_disbursement_type_id_fkey";
ALTER TABLE "request_for_payment_details" DROP CONSTRAINT "request_for_payment_details_disbursement_type_id_fkey";
ALTER TABLE "parties" DROP CONSTRAINT "parties_employee_payable_disbursement_type_id_fkey";
ALTER TABLE "advances_to_suppliers" DROP CONSTRAINT "advances_to_suppliers_disbursement_type_id_fkey";

UPDATE "cash_voucher_details" SET "disbursement_type_id" = NULL WHERE "disbursement_type_id" NOT IN (SELECT "id" FROM "disbursement_types");
UPDATE "disbursement_voucher_details" SET "disbursement_type_id" = NULL WHERE "disbursement_type_id" NOT IN (SELECT "id" FROM "disbursement_types");
UPDATE "cash_advances" SET "disbursement_type_id" = NULL WHERE "disbursement_type_id" NOT IN (SELECT "id" FROM "disbursement_types");
UPDATE "petty_cash_voucher_details" SET "disbursement_type_id" = NULL WHERE "disbursement_type_id" NOT IN (SELECT "id" FROM "disbursement_types");
UPDATE "petty_cash_replenishment_details" SET "disbursement_type_id" = NULL WHERE "disbursement_type_id" NOT IN (SELECT "id" FROM "disbursement_types");
UPDATE "revolving_fund_details" SET "disbursement_type_id" = NULL WHERE "disbursement_type_id" NOT IN (SELECT "id" FROM "disbursement_types");
UPDATE "revolving_fund_replenishment_details" SET "disbursement_type_id" = NULL WHERE "disbursement_type_id" NOT IN (SELECT "id" FROM "disbursement_types");
UPDATE "request_for_payment_details" SET "disbursement_type_id" = NULL WHERE "disbursement_type_id" NOT IN (SELECT "id" FROM "disbursement_types");
UPDATE "parties" SET "employee_payable_disbursement_type_id" = NULL WHERE "employee_payable_disbursement_type_id" NOT IN (SELECT "id" FROM "disbursement_types");
UPDATE "advances_to_suppliers" SET "disbursement_type_id" = NULL WHERE "disbursement_type_id" NOT IN (SELECT "id" FROM "disbursement_types");

DROP TABLE "default_accounts";

DROP TYPE "DefaultAccountTemplateType";

ALTER TABLE "cash_voucher_details" ADD CONSTRAINT "cash_voucher_details_disbursement_type_id_fkey" FOREIGN KEY ("disbursement_type_id") REFERENCES "disbursement_types"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "disbursement_voucher_details" ADD CONSTRAINT "disbursement_voucher_details_disbursement_type_id_fkey" FOREIGN KEY ("disbursement_type_id") REFERENCES "disbursement_types"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "cash_advances" ADD CONSTRAINT "cash_advances_disbursement_type_id_fkey" FOREIGN KEY ("disbursement_type_id") REFERENCES "disbursement_types"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "petty_cash_voucher_details" ADD CONSTRAINT "petty_cash_voucher_details_disbursement_type_id_fkey" FOREIGN KEY ("disbursement_type_id") REFERENCES "disbursement_types"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "petty_cash_replenishment_details" ADD CONSTRAINT "petty_cash_replenishment_details_disbursement_type_id_fkey" FOREIGN KEY ("disbursement_type_id") REFERENCES "disbursement_types"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "revolving_fund_details" ADD CONSTRAINT "revolving_fund_details_disbursement_type_id_fkey" FOREIGN KEY ("disbursement_type_id") REFERENCES "disbursement_types"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "revolving_fund_replenishment_details" ADD CONSTRAINT "revolving_fund_replenishment_details_disbursement_type_id_fkey" FOREIGN KEY ("disbursement_type_id") REFERENCES "disbursement_types"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "request_for_payment_details" ADD CONSTRAINT "request_for_payment_details_disbursement_type_id_fkey" FOREIGN KEY ("disbursement_type_id") REFERENCES "disbursement_types"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "parties" ADD CONSTRAINT "parties_employee_payable_disbursement_type_id_fkey" FOREIGN KEY ("employee_payable_disbursement_type_id") REFERENCES "disbursement_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "advances_to_suppliers" ADD CONSTRAINT "advances_to_suppliers_disbursement_type_id_fkey" FOREIGN KEY ("disbursement_type_id") REFERENCES "disbursement_types"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "journal_voucher_details" ADD CONSTRAINT "journal_voucher_details_disbursement_type_id_fkey" FOREIGN KEY ("disbursement_type_id") REFERENCES "disbursement_types"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "journal_voucher_details" ADD CONSTRAINT "journal_voucher_details_collection_type_id_fkey" FOREIGN KEY ("collection_type_id") REFERENCES "collection_types"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "disbursement_types" ADD CONSTRAINT "disbursement_types_expense_coa_id_fkey" FOREIGN KEY ("expense_coa_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "collection_types" ADD CONSTRAINT "collection_types_revenue_coa_id_fkey" FOREIGN KEY ("revenue_coa_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
