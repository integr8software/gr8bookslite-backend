ALTER TABLE "petty_cash_vouchers" ADD COLUMN "project_id" BIGINT;
ALTER TABLE "petty_cash_vouchers" RENAME COLUMN "project_code" TO "project_code_snapshot";
ALTER TABLE "petty_cash_vouchers" RENAME COLUMN "project_name" TO "project_name_snapshot";

UPDATE "petty_cash_vouchers" AS voucher
SET "project_id" = project."id"
FROM "project_maintenance" AS project
WHERE voucher."company_id" = project."company_id"
  AND voucher."project_code_snapshot" = project."project_code"
  AND voucher."project_code_snapshot" IS NOT NULL;

CREATE INDEX "petty_cash_vouchers_project_id_idx" ON "petty_cash_vouchers"("project_id");

ALTER TABLE "petty_cash_vouchers" ADD CONSTRAINT "petty_cash_vouchers_project_id_fkey"
  FOREIGN KEY ("project_id") REFERENCES "project_maintenance"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "petty_cash_vouchers" DROP CONSTRAINT IF EXISTS "petty_cash_vouchers_credit_account_id_fkey";
ALTER TABLE "petty_cash_vouchers" DROP COLUMN "credit_account_id", DROP COLUMN "account_code_snapshot";

UPDATE "petty_cash_voucher_details"
SET "gross_amount" = "amount"
WHERE "gross_amount" = 0 AND "amount" <> 0;

UPDATE "petty_cash_voucher_details"
SET "particulars" = CASE
  WHEN "particulars" IS NULL OR BTRIM("particulars") = '' THEN "remarks"
  WHEN "remarks" IS NOT NULL AND BTRIM("remarks") <> '' AND "remarks" <> "particulars"
    THEN LEFT("particulars" || E'\n' || "remarks", 500)
  ELSE "particulars"
END
WHERE "remarks" IS NOT NULL AND BTRIM("remarks") <> '';

ALTER TABLE "petty_cash_voucher_details" RENAME COLUMN "disburse_amount" TO "net_payable_amount";
ALTER TABLE "petty_cash_voucher_details" RENAME COLUMN "supplier_code_snapshot" TO "party_code_snapshot";
ALTER TABLE "petty_cash_voucher_details" RENAME COLUMN "supplier_name_snapshot" TO "party_name_snapshot";

ALTER TABLE "petty_cash_voucher_details"
  ADD COLUMN "expense_type_id" BIGINT,
  ADD COLUMN "expense_type_snapshot" VARCHAR(250),
  ADD COLUMN "expense_account_id" BIGINT,
  ADD COLUMN "account_code_snapshot" VARCHAR(80),
  ADD COLUMN "account_title_snapshot" VARCHAR(250);

UPDATE "petty_cash_voucher_details"
SET "expense_type_snapshot" = NULLIF(BTRIM("expense_type"), '');

UPDATE "petty_cash_voucher_details" AS detail
SET "expense_type_id" = expense_type."id",
    "expense_account_id" = expense_type."expense_coa_id",
    "account_code_snapshot" = account."account_code",
    "account_title_snapshot" = account."account_title"
FROM "default_accounts" AS expense_type
LEFT JOIN "chart_accounts" AS account ON account."id" = expense_type."expense_coa_id"
WHERE detail."company_id" = expense_type."company_id"
  AND expense_type."type" = 'EXPENSE'
  AND expense_type."name" = detail."expense_type"
  AND expense_type."deleted_at" IS NULL;

CREATE INDEX "petty_cash_voucher_details_expense_type_id_idx" ON "petty_cash_voucher_details"("expense_type_id");
CREATE INDEX "petty_cash_voucher_details_expense_account_id_idx" ON "petty_cash_voucher_details"("expense_account_id");
ALTER TABLE "petty_cash_voucher_details" ADD CONSTRAINT "petty_cash_voucher_details_expense_type_id_fkey"
  FOREIGN KEY ("expense_type_id") REFERENCES "default_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "petty_cash_voucher_details" ADD CONSTRAINT "petty_cash_voucher_details_expense_account_id_fkey"
  FOREIGN KEY ("expense_account_id") REFERENCES "chart_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "petty_cash_voucher_details" DROP COLUMN "amount", DROP COLUMN "or_no", DROP COLUMN "remarks", DROP COLUMN "tin_no", DROP COLUMN "expense_type";
