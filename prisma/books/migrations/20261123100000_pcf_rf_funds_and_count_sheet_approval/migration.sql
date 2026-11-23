-- PCF/RF fund master (module PRFM) and approval-aware PCF/RF Count Sheet statuses.

-- 1. Fund master
CREATE TABLE "pcf_rf_funds" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER,
    "fund_type" VARCHAR(20) NOT NULL,
    "fund_code" VARCHAR(50) NOT NULL,
    "fund_name" VARCHAR(150) NOT NULL,
    "custodian_party_id" BIGINT,
    "authorized_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "location" VARCHAR(150) NOT NULL DEFAULT '',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "remarks" VARCHAR(500),
    "created_by_user_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by_user_id" INTEGER,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "pcf_rf_funds_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "pcf_rf_funds_company_fund_code_key" ON "pcf_rf_funds"("company_id", "fund_code");
CREATE INDEX "pcf_rf_funds_company_type_active_idx" ON "pcf_rf_funds"("company_id", "fund_type", "is_active");
CREATE INDEX "pcf_rf_funds_custodian_party_id_idx" ON "pcf_rf_funds"("custodian_party_id");
ALTER TABLE "pcf_rf_funds" ADD CONSTRAINT "pcf_rf_funds_custodian_party_id_fkey" FOREIGN KEY ("custodian_party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 2. Count sheet -> fund. petty_cash_fund_id was a reserved free-form id with no table behind it; it becomes fund_id
--    and any old values are cleared so the foreign key can be added.
ALTER TABLE "pcf_rf_count_sheets" RENAME COLUMN "petty_cash_fund_id" TO "fund_id";
UPDATE "pcf_rf_count_sheets" SET "fund_id" = NULL;
CREATE INDEX "pcf_rf_count_sheets_company_fund_count_date_idx" ON "pcf_rf_count_sheets"("company_id", "fund_id", "count_date");
ALTER TABLE "pcf_rf_count_sheets" ADD CONSTRAINT "pcf_rf_count_sheets_fund_id_fkey" FOREIGN KEY ("fund_id") REFERENCES "pcf_rf_funds"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 3. Count time is 24-hour HH:mm from a time picker. Earlier "h:mm AM/PM" text is converted; anything else is kept as is.
UPDATE "pcf_rf_count_sheets"
SET "count_time" = to_char(to_timestamp(upper(trim("count_time")), 'HH12:MI AM'), 'HH24:MI')
WHERE upper(trim("count_time")) ~ '^(0?[1-9]|1[0-2]):[0-5][0-9] ?(AM|PM)$';
ALTER TABLE "pcf_rf_count_sheets" ALTER COLUMN "count_time" SET DEFAULT '12:00';

-- 4. Status: Draft/Submitted text becomes the approval-aware enum. A submitted sheet was final, so it becomes SAVED.
CREATE TYPE "PcfRfCountSheetStatus" AS ENUM ('DRAFT', 'FOR_APPROVAL', 'SAVED', 'DISAPPROVED', 'CANCELLED');
ALTER TABLE "pcf_rf_count_sheets" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "pcf_rf_count_sheets" ALTER COLUMN "status" TYPE "PcfRfCountSheetStatus"
    USING (CASE WHEN lower("status") = 'submitted' THEN 'SAVED' ELSE 'DRAFT' END)::"PcfRfCountSheetStatus";
ALTER TABLE "pcf_rf_count_sheets" ALTER COLUMN "status" SET DEFAULT 'DRAFT';

-- 5. Approval actors (approved_at already exists)
ALTER TABLE "pcf_rf_count_sheets" ADD COLUMN "approved_by_user_id" INTEGER;
ALTER TABLE "pcf_rf_count_sheets" ADD COLUMN "disapproved_by_user_id" INTEGER;
ALTER TABLE "pcf_rf_count_sheets" ADD COLUMN "disapproved_at" TIMESTAMP(3);
ALTER TABLE "pcf_rf_count_sheets" ADD COLUMN "cancelled_by_user_id" INTEGER;
ALTER TABLE "pcf_rf_count_sheets" ADD COLUMN "cancelled_at" TIMESTAMP(3);
-- approved_at held the typed signatory date, not an approval action.
UPDATE "pcf_rf_count_sheets" SET "approved_at" = NULL;

-- 6. Typed signatories are removed; approval comes from the approval setup. Report bindings use the creator and approver users.
ALTER TABLE "pcf_rf_count_sheets" DROP COLUMN "prepared_by_name";
ALTER TABLE "pcf_rf_count_sheets" DROP COLUMN "prepared_by_title";
ALTER TABLE "pcf_rf_count_sheets" DROP COLUMN "prepared_at";
ALTER TABLE "pcf_rf_count_sheets" DROP COLUMN "witnessed_by_name";
ALTER TABLE "pcf_rf_count_sheets" DROP COLUMN "witnessed_by_title";
ALTER TABLE "pcf_rf_count_sheets" DROP COLUMN "witnessed_at";
ALTER TABLE "pcf_rf_count_sheets" DROP COLUMN "approved_by_name";
ALTER TABLE "pcf_rf_count_sheets" DROP COLUMN "approved_by_title";
