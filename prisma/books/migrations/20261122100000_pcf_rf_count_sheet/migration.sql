-- PCF/RF Count Sheet (formerly Count Sheet, module code CS -> PRCS).
-- Renames tables, keys and indexes in place so saved count sheets are preserved, then adds
-- custodian, responsibility center, attachments and approval-aware statuses. The typed fund, fund code,
-- location and counted-by columns are removed; any values they hold are kept in remarks first.

-- 1. Table renames
ALTER TABLE "petty_cash_count_sheets" RENAME TO "pcf_rf_count_sheets";
ALTER TABLE "petty_cash_count_denominations" RENAME TO "pcf_rf_count_sheet_denominations";
ALTER TABLE "petty_cash_count_checks" RENAME TO "pcf_rf_count_sheet_checks";
ALTER TABLE "petty_cash_count_vouchers" RENAME TO "pcf_rf_count_sheet_vouchers";

ALTER TABLE "pcf_rf_count_sheets" RENAME CONSTRAINT "petty_cash_count_sheets_pkey" TO "pcf_rf_count_sheets_pkey";
ALTER TABLE "pcf_rf_count_sheet_denominations" RENAME CONSTRAINT "petty_cash_count_denominations_pkey" TO "pcf_rf_count_sheet_denominations_pkey";
ALTER TABLE "pcf_rf_count_sheet_checks" RENAME CONSTRAINT "petty_cash_count_checks_pkey" TO "pcf_rf_count_sheet_checks_pkey";
ALTER TABLE "pcf_rf_count_sheet_vouchers" RENAME CONSTRAINT "petty_cash_count_vouchers_pkey" TO "pcf_rf_count_sheet_vouchers_pkey";

ALTER TABLE "pcf_rf_count_sheet_denominations" RENAME CONSTRAINT "petty_cash_count_denominations_count_sheet_id_fkey" TO "pcf_rf_count_sheet_denominations_count_sheet_id_fkey";
ALTER TABLE "pcf_rf_count_sheet_checks" RENAME CONSTRAINT "petty_cash_count_checks_count_sheet_id_fkey" TO "pcf_rf_count_sheet_checks_count_sheet_id_fkey";
ALTER TABLE "pcf_rf_count_sheet_vouchers" RENAME CONSTRAINT "petty_cash_count_vouchers_count_sheet_id_fkey" TO "pcf_rf_count_sheet_vouchers_count_sheet_id_fkey";

ALTER SEQUENCE IF EXISTS "petty_cash_count_sheets_id_seq" RENAME TO "pcf_rf_count_sheets_id_seq";
ALTER SEQUENCE IF EXISTS "petty_cash_count_denominations_id_seq" RENAME TO "pcf_rf_count_sheet_denominations_id_seq";
ALTER SEQUENCE IF EXISTS "petty_cash_count_checks_id_seq" RENAME TO "pcf_rf_count_sheet_checks_id_seq";
ALTER SEQUENCE IF EXISTS "petty_cash_count_vouchers_id_seq" RENAME TO "pcf_rf_count_sheet_vouchers_id_seq";

ALTER INDEX "petty_cash_count_sheets_company_status_idx" RENAME TO "pcf_rf_count_sheets_company_status_idx";
ALTER INDEX "petty_cash_count_sheets_company_count_date_idx" RENAME TO "pcf_rf_count_sheets_company_count_date_idx";
ALTER INDEX "petty_cash_count_sheets_company_sheet_no_key" RENAME TO "pcf_rf_count_sheets_company_sheet_no_key";
ALTER INDEX "petty_cash_count_denominations_count_sheet_id_idx" RENAME TO "pcf_rf_count_sheet_denominations_count_sheet_id_idx";
ALTER INDEX "petty_cash_count_checks_count_sheet_id_idx" RENAME TO "pcf_rf_count_sheet_checks_count_sheet_id_idx";
ALTER INDEX "petty_cash_count_vouchers_count_sheet_id_idx" RENAME TO "pcf_rf_count_sheet_vouchers_count_sheet_id_idx";

-- 2. "Total Checks on Hand" becomes "Unreleased Checks"; values are kept.
ALTER TABLE "pcf_rf_count_sheets" RENAME COLUMN "total_checks_on_hand" TO "total_unreleased_checks";

-- 3. Custodian party
ALTER TABLE "pcf_rf_count_sheets" ADD COLUMN "custodian_party_id" BIGINT;
CREATE INDEX "pcf_rf_count_sheets_custodian_party_id_idx" ON "pcf_rf_count_sheets"("custodian_party_id");
ALTER TABLE "pcf_rf_count_sheets" ADD CONSTRAINT "pcf_rf_count_sheets_custodian_party_id_fkey" FOREIGN KEY ("custodian_party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 4. Detail snapshots
ALTER TABLE "pcf_rf_count_sheet_denominations" ADD COLUMN "kind" VARCHAR(10);

ALTER TABLE "pcf_rf_count_sheet_checks"
  ADD COLUMN "dv_id" BIGINT,
  ADD COLUMN "dv_no" VARCHAR(80),
  ADD COLUMN "bank_name" VARCHAR(150),
  ADD COLUMN "payee_name" VARCHAR(255),
  ALTER COLUMN "bank_payee" SET DEFAULT '',
  ALTER COLUMN "check_no" TYPE VARCHAR(80);

ALTER TABLE "pcf_rf_count_sheet_vouchers"
  ADD COLUMN "source_module" VARCHAR(10) NOT NULL DEFAULT 'PCV',
  ADD COLUMN "payee" VARCHAR(255),
  ADD COLUMN "particulars" TEXT;
UPDATE "pcf_rf_count_sheet_vouchers" v
SET "source_module" = 'RF'
FROM "pcf_rf_count_sheets" s
WHERE s."id" = v."count_sheet_id" AND s."fund_type" = 'REVOLVING_FUND';

-- 5. Disbursement Voucher check releases (no journal entry; audited on the DV)
CREATE TABLE "disbursement_voucher_check_releases" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "dv_id" BIGINT NOT NULL,
    "check_no" VARCHAR(80) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'RELEASED',
    "released_at" DATE,
    "released_to" VARCHAR(255),
    "released_by_user_id" INTEGER,
    "remarks" VARCHAR(500),
    "last_correction_reason" VARCHAR(500),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by_user_id" INTEGER,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "disbursement_voucher_check_releases_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "disbursement_voucher_check_releases_dv_check_no_key" ON "disbursement_voucher_check_releases"("dv_id", "check_no");
CREATE INDEX "disbursement_voucher_check_releases_company_status_idx" ON "disbursement_voucher_check_releases"("company_id", "status");
ALTER TABLE "disbursement_voucher_check_releases" ADD CONSTRAINT "disbursement_voucher_check_releases_dv_id_fkey" FOREIGN KEY ("dv_id") REFERENCES "disbursement_vouchers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 6. Available cash denominations (reference data; PHP for now, other countries are added as rows)
CREATE TABLE "currency_denominations" (
    "id" SERIAL NOT NULL,
    "country_code" VARCHAR(2) NOT NULL,
    "currency_code" VARCHAR(3) NOT NULL,
    "value" DECIMAL(12,2) NOT NULL,
    "kind" VARCHAR(10) NOT NULL,
    "label" VARCHAR(40) NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "currency_denominations_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "currency_denominations_currency_kind_value_key" ON "currency_denominations"("currency_code", "kind", "value");
CREATE INDEX "currency_denominations_currency_active_idx" ON "currency_denominations"("currency_code", "is_active");
INSERT INTO "currency_denominations" ("country_code", "currency_code", "value", "kind", "label", "sort_order", "updated_at") VALUES
  ('PH', 'PHP', 1000.00, 'BILL', 'PHP 1,000', 10, CURRENT_TIMESTAMP),
  ('PH', 'PHP', 500.00, 'BILL', 'PHP 500', 20, CURRENT_TIMESTAMP),
  ('PH', 'PHP', 200.00, 'BILL', 'PHP 200', 30, CURRENT_TIMESTAMP),
  ('PH', 'PHP', 100.00, 'BILL', 'PHP 100', 40, CURRENT_TIMESTAMP),
  ('PH', 'PHP', 50.00, 'BILL', 'PHP 50', 50, CURRENT_TIMESTAMP),
  ('PH', 'PHP', 20.00, 'BILL', 'PHP 20', 60, CURRENT_TIMESTAMP),
  ('PH', 'PHP', 20.00, 'COIN', 'PHP 20', 70, CURRENT_TIMESTAMP),
  ('PH', 'PHP', 10.00, 'COIN', 'PHP 10', 80, CURRENT_TIMESTAMP),
  ('PH', 'PHP', 5.00, 'COIN', 'PHP 5', 90, CURRENT_TIMESTAMP),
  ('PH', 'PHP', 1.00, 'COIN', 'PHP 1', 100, CURRENT_TIMESTAMP),
  ('PH', 'PHP', 0.25, 'COIN', '25 centavos', 110, CURRENT_TIMESTAMP),
  ('PH', 'PHP', 0.10, 'COIN', '10 centavos', 120, CURRENT_TIMESTAMP),
  ('PH', 'PHP', 0.05, 'COIN', '5 centavos', 130, CURRENT_TIMESTAMP),
  ('PH', 'PHP', 0.01, 'COIN', '1 centavo', 140, CURRENT_TIMESTAMP);

-- 7. Module code strings stored in books tables (approvals, report layouts, settings, OCR, account mappings).
DO $$
DECLARE target record;
BEGIN
  FOR target IN
    SELECT table_name, column_name, character_maximum_length AS max_length FROM information_schema.columns
    WHERE table_schema = current_schema() AND column_name IN ('module_code', 'module_scope')
  LOOP
    EXECUTE format('UPDATE %I SET %I = %L WHERE %I = %L', target.table_name, target.column_name, 'PRCS', target.column_name, 'CS');
    -- Only columns wide enough to hold a module key can contain the old key (e.g. module_settings stores codes only).
    IF target.max_length IS NULL OR target.max_length >= length('cash-disbursement-pcf-rf-count-sheet') THEN
      EXECUTE format('UPDATE %I SET %I = %L WHERE %I = %L', target.table_name, target.column_name, 'cash-disbursement-pcf-rf-count-sheet', target.column_name, 'cash-disbursement-count-sheet');
    END IF;
  END LOOP;
END $$;
UPDATE "approval_rules" SET "module_name" = 'PCF/RF Count Sheet' WHERE "module_name" = 'Count Sheet';
UPDATE "ocr_module_configs" SET "module_name" = 'PCF/RF Count Sheet' WHERE "module_name" = 'Count Sheet';

-- 8. Count time is 24-hour HH:mm from a time picker. Earlier "h:mm AM/PM" text is converted; anything else is kept as is.
UPDATE "pcf_rf_count_sheets"
SET "count_time" = to_char(to_timestamp(upper(trim("count_time")), 'HH12:MI AM'), 'HH24:MI')
WHERE upper(trim("count_time")) ~ '^(0?[1-9]|1[0-2]):[0-5][0-9] ?(AM|PM)$';
ALTER TABLE "pcf_rf_count_sheets" ALTER COLUMN "count_time" SET DEFAULT '08:00';

-- 9. Status: Draft/Submitted text becomes the approval-aware enum. A submitted sheet was final, so it becomes SAVED.
CREATE TYPE "PcfRfCountSheetStatus" AS ENUM ('DRAFT', 'FOR_APPROVAL', 'SAVED', 'DISAPPROVED', 'CANCELLED');
ALTER TABLE "pcf_rf_count_sheets" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "pcf_rf_count_sheets" ALTER COLUMN "status" TYPE "PcfRfCountSheetStatus"
    USING (CASE WHEN lower("status") = 'submitted' THEN 'SAVED' ELSE 'DRAFT' END)::"PcfRfCountSheetStatus";
ALTER TABLE "pcf_rf_count_sheets" ALTER COLUMN "status" SET DEFAULT 'DRAFT';

-- 10. Approval actors (approved_at already exists)
ALTER TABLE "pcf_rf_count_sheets" ADD COLUMN "approved_by_user_id" INTEGER;
ALTER TABLE "pcf_rf_count_sheets" ADD COLUMN "disapproved_by_user_id" INTEGER;
ALTER TABLE "pcf_rf_count_sheets" ADD COLUMN "disapproved_at" TIMESTAMP(3);
ALTER TABLE "pcf_rf_count_sheets" ADD COLUMN "cancelled_by_user_id" INTEGER;
ALTER TABLE "pcf_rf_count_sheets" ADD COLUMN "cancelled_at" TIMESTAMP(3);
-- approved_at held the typed signatory date, not an approval action.
UPDATE "pcf_rf_count_sheets" SET "approved_at" = NULL;

-- 11. Typed signatories are removed; approval comes from the approval setup. Report bindings use the creator and approver users.
ALTER TABLE "pcf_rf_count_sheets" DROP COLUMN "prepared_by_name";
ALTER TABLE "pcf_rf_count_sheets" DROP COLUMN "prepared_by_title";
ALTER TABLE "pcf_rf_count_sheets" DROP COLUMN "prepared_at";
ALTER TABLE "pcf_rf_count_sheets" DROP COLUMN "witnessed_by_name";
ALTER TABLE "pcf_rf_count_sheets" DROP COLUMN "witnessed_by_title";
ALTER TABLE "pcf_rf_count_sheets" DROP COLUMN "witnessed_at";
ALTER TABLE "pcf_rf_count_sheets" DROP COLUMN "approved_by_name";
ALTER TABLE "pcf_rf_count_sheets" DROP COLUMN "approved_by_title";

-- 12. Responsibility center (id plus code and name snapshots, as on other cash disbursement transactions)
ALTER TABLE "pcf_rf_count_sheets"
  ADD COLUMN "responsibility_center_id" BIGINT,
  ADD COLUMN "responsibility_center_code_snapshot" VARCHAR(80),
  ADD COLUMN "responsibility_center_snapshot" VARCHAR(150);
CREATE INDEX "pcf_rf_count_sheets_responsibility_center_id_idx" ON "pcf_rf_count_sheets"("responsibility_center_id");
ALTER TABLE "pcf_rf_count_sheets" ADD CONSTRAINT "pcf_rf_count_sheets_responsibility_center_id_fkey" FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 13. Attachment metadata (OCR scan-and-store)
ALTER TABLE "pcf_rf_count_sheets" ADD COLUMN "attachments" JSONB NOT NULL DEFAULT '[]';

-- 14. Typed fund name, fund code, location and counted-by are no longer part of the count sheet. Values on sheets saved
--     before the change are appended to remarks so the history stays readable; the reserved petty_cash_fund_id had no
--     table behind it and is dropped as is.
UPDATE "pcf_rf_count_sheets"
SET "remarks" = concat_ws(
  chr(10),
  NULLIF(trim(coalesce("remarks", '')), ''),
  'Legacy count details: ' || concat_ws(
    ', ',
    'Fund ' || COALESCE(
      NULLIF(trim("petty_cash_fund_name"), '') || ' (' || NULLIF(trim("fund_code"), '') || ')',
      NULLIF(trim("petty_cash_fund_name"), ''),
      NULLIF(trim("fund_code"), '')
    ),
    'Location ' || NULLIF(trim("location"), ''),
    'Counted by ' || NULLIF(trim("counted_by"), '')
  )
)
WHERE trim("petty_cash_fund_name") <> '' OR trim("fund_code") <> '' OR trim("location") <> '' OR trim("counted_by") <> '';

ALTER TABLE "pcf_rf_count_sheets"
  DROP COLUMN "petty_cash_fund_id",
  DROP COLUMN "petty_cash_fund_name",
  DROP COLUMN "fund_code",
  DROP COLUMN "counted_by",
  DROP COLUMN "location";
