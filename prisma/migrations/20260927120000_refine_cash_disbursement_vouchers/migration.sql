ALTER TABLE "cash_voucher_details" RENAME COLUMN "net_amount" TO "net_of_vat_amount";
ALTER TABLE "cash_voucher_details" RENAME COLUMN "ewt_id" TO "atc_id";
ALTER TABLE "cash_voucher_details" RENAME COLUMN "ewt_percent" TO "atc_rate";
ALTER TABLE "cash_voucher_details" RENAME COLUMN "ewt_amount" TO "atc_amount";
ALTER TABLE "cash_voucher_details" RENAME COLUMN "disburse_amount" TO "net_payable_amount";
ALTER TABLE "cash_voucher_details" RENAME COLUMN "ref_id" TO "reference_id";
ALTER TABLE "cash_vouchers" ADD COLUMN "temporary_transaction_no" VARCHAR(120);

ALTER TABLE "disbursement_voucher_details" RENAME COLUMN "net_amount" TO "net_of_vat_amount";
ALTER TABLE "disbursement_voucher_details" RENAME COLUMN "ewt_id" TO "atc_id";
ALTER TABLE "disbursement_voucher_details" RENAME COLUMN "ewt_percent" TO "atc_rate";
ALTER TABLE "disbursement_voucher_details" RENAME COLUMN "ewt_amount" TO "atc_amount";
ALTER TABLE "disbursement_voucher_details" RENAME COLUMN "disburse_amount" TO "net_payable_amount";
ALTER TABLE "disbursement_voucher_details" RENAME COLUMN "ref_id" TO "reference_id";
ALTER TABLE "disbursement_vouchers" RENAME COLUMN "temporary_id" TO "temporary_transaction_no";
CREATE INDEX "cash_vouchers_company_temporary_transaction_no_idx"
  ON "cash_vouchers"("company_id", "temporary_transaction_no");
ALTER INDEX "disbursement_vouchers_company_temporary_id_idx"
  RENAME TO "disbursement_vouchers_company_temporary_transaction_no_idx";
ALTER INDEX "cash_voucher_details_ewt_id_idx" RENAME TO "cash_voucher_details_atc_id_idx";
ALTER TABLE "cash_voucher_details" RENAME CONSTRAINT "cash_voucher_details_ewt_id_fkey" TO "cash_voucher_details_atc_id_fkey";
ALTER INDEX "disbursement_voucher_details_ewt_id_idx" RENAME TO "disbursement_voucher_details_atc_id_idx";
ALTER TABLE "disbursement_voucher_details" RENAME CONSTRAINT "disbursement_voucher_details_ewt_id_fkey" TO "disbursement_voucher_details_atc_id_fkey";

ALTER TABLE "cash_vouchers" RENAME COLUMN "voucher_date" TO "document_date";
ALTER INDEX "cash_vouchers_company_voucher_date_idx" RENAME TO "cash_vouchers_company_document_date_idx";
ALTER TABLE "disbursement_vouchers" RENAME COLUMN "voucher_date" TO "document_date";
ALTER INDEX "disbursement_vouchers_company_voucher_date_idx" RENAME TO "disbursement_vouchers_company_document_date_idx";

ALTER TABLE "petty_cash_voucher_details" RENAME COLUMN "expense_type_id" TO "disbursement_type_id";
ALTER TABLE "petty_cash_voucher_details" RENAME COLUMN "expense_type_snapshot" TO "disbursement_type_snapshot";
ALTER INDEX "petty_cash_voucher_details_expense_type_id_idx" RENAME TO "petty_cash_voucher_details_disbursement_type_id_idx";
ALTER TABLE "petty_cash_voucher_details" RENAME CONSTRAINT "petty_cash_voucher_details_expense_type_id_fkey" TO "petty_cash_voucher_details_disbursement_type_id_fkey";
ALTER TABLE "petty_cash_voucher_details" RENAME COLUMN "net_amount" TO "net_of_vat_amount";
ALTER TABLE "petty_cash_voucher_details" RENAME COLUMN "ewt_id" TO "atc_id";
ALTER TABLE "petty_cash_voucher_details" RENAME COLUMN "ewt_percent" TO "atc_rate";
ALTER TABLE "petty_cash_voucher_details" RENAME COLUMN "ewt_amount" TO "atc_amount";
ALTER INDEX "petty_cash_voucher_details_ewt_id_idx" RENAME TO "petty_cash_voucher_details_atc_id_idx";
ALTER TABLE "petty_cash_voucher_details" RENAME CONSTRAINT "petty_cash_voucher_details_ewt_id_fkey" TO "petty_cash_voucher_details_atc_id_fkey";


ALTER TABLE "cash_vouchers" RENAME COLUMN "reference_no" TO "reference_no_snapshot";
ALTER TABLE "cash_vouchers" RENAME COLUMN "voucher_reference_no" TO "voucher_reference_no_snapshot";
ALTER TABLE "cash_vouchers" RENAME COLUMN "invoice_reference_no" TO "invoice_reference_no_snapshot";
ALTER TABLE "cash_vouchers" ADD COLUMN "reference_id" BIGINT;
ALTER TABLE "cash_vouchers" RENAME COLUMN "project_code" TO "project_code_snapshot";
ALTER TABLE "cash_vouchers" RENAME COLUMN "project_name" TO "project_name_snapshot";
ALTER TABLE "cash_vouchers" ADD COLUMN "project_id" BIGINT;
ALTER TABLE "cash_vouchers" ADD CONSTRAINT "cash_vouchers_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project_maintenance"("id") ON DELETE SET NULL ON UPDATE CASCADE;
UPDATE "cash_vouchers" AS voucher SET "project_id" = project."id"
FROM "project_maintenance" AS project
WHERE voucher."project_id" IS NULL AND voucher."project_code_snapshot" = project."project_code" AND voucher."company_id" = project."company_id";

ALTER TABLE "disbursement_vouchers" RENAME COLUMN "reference_no" TO "reference_no_snapshot";
ALTER TABLE "disbursement_vouchers" RENAME COLUMN "voucher_reference_no" TO "voucher_reference_no_snapshot";
ALTER TABLE "disbursement_vouchers" RENAME COLUMN "invoice_reference_no" TO "invoice_reference_no_snapshot";
ALTER TABLE "disbursement_vouchers" ADD COLUMN "reference_id" BIGINT;
ALTER TABLE "disbursement_vouchers" RENAME COLUMN "project_code" TO "project_code_snapshot";
ALTER TABLE "disbursement_vouchers" RENAME COLUMN "project_name" TO "project_name_snapshot";
ALTER TABLE "disbursement_vouchers" ADD COLUMN "project_id" BIGINT;
ALTER TABLE "disbursement_vouchers" ADD CONSTRAINT "disbursement_vouchers_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project_maintenance"("id") ON DELETE SET NULL ON UPDATE CASCADE;
UPDATE "disbursement_vouchers" AS voucher SET "project_id" = project."id"
FROM "project_maintenance" AS project
WHERE voucher."project_id" IS NULL AND voucher."project_code_snapshot" = project."project_code" AND voucher."company_id" = project."company_id";

CREATE INDEX "cash_vouchers_project_id_idx" ON "cash_vouchers"("project_id");
CREATE INDEX "cash_vouchers_reference_module_id_idx" ON "cash_vouchers"("reference_module", "reference_id");
CREATE INDEX "disbursement_vouchers_project_id_idx" ON "disbursement_vouchers"("project_id");
CREATE INDEX "disbursement_vouchers_reference_module_id_idx" ON "disbursement_vouchers"("reference_module", "reference_id");

ALTER TABLE "cash_voucher_details" RENAME COLUMN "voucher_id" TO "cv_id";
ALTER TABLE "cash_voucher_details" RENAME CONSTRAINT "cash_voucher_details_voucher_id_fkey" TO "cash_voucher_details_cv_id_fkey";
ALTER TABLE "disbursement_voucher_details" RENAME COLUMN "voucher_id" TO "dv_id";
ALTER TABLE "disbursement_voucher_details" RENAME CONSTRAINT "disbursement_voucher_details_voucher_id_fkey" TO "disbursement_voucher_details_dv_id_fkey";

UPDATE "cash_voucher_details" SET "particulars" = COALESCE(NULLIF("particulars", ''), "remarks") WHERE "remarks" IS NOT NULL;
UPDATE "disbursement_voucher_details" SET "particulars" = COALESCE(NULLIF("particulars", ''), "remarks") WHERE "remarks" IS NOT NULL;
ALTER TABLE "cash_voucher_details" DROP COLUMN "remarks";
ALTER TABLE "disbursement_voucher_details" DROP COLUMN "remarks";

ALTER TABLE "cash_voucher_details" ADD COLUMN "disbursement_type_id" BIGINT;
ALTER TABLE "cash_voucher_details" ADD COLUMN "disbursement_type_snapshot" VARCHAR(250);
ALTER TABLE "cash_voucher_details" ADD CONSTRAINT "cash_voucher_details_disbursement_type_id_fkey" FOREIGN KEY ("disbursement_type_id") REFERENCES "default_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "cash_voucher_details_disbursement_type_id_idx" ON "cash_voucher_details"("disbursement_type_id");
ALTER TABLE "disbursement_voucher_details" ADD COLUMN "disbursement_type_id" BIGINT;
ALTER TABLE "disbursement_voucher_details" ADD COLUMN "disbursement_type_snapshot" VARCHAR(250);
ALTER TABLE "disbursement_voucher_details" ADD CONSTRAINT "disbursement_voucher_details_disbursement_type_id_fkey" FOREIGN KEY ("disbursement_type_id") REFERENCES "default_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "disbursement_voucher_details_disbursement_type_id_idx" ON "disbursement_voucher_details"("disbursement_type_id");

UPDATE "cash_voucher_details" AS detail SET "disbursement_type_snapshot" = voucher."disbursement_type"
FROM "cash_vouchers" AS voucher
WHERE detail."cv_id" = voucher."id" AND detail."disbursement_type_snapshot" IS NULL;
UPDATE "disbursement_voucher_details" AS detail SET "disbursement_type_snapshot" = voucher."disbursement_type"
FROM "disbursement_vouchers" AS voucher
WHERE detail."dv_id" = voucher."id" AND detail."disbursement_type_snapshot" IS NULL;
ALTER TABLE "cash_vouchers" DROP COLUMN "disbursement_type";
ALTER TABLE "disbursement_vouchers" DROP COLUMN "disbursement_type";

ALTER TABLE "petty_cash_vouchers" ADD COLUMN "temporary_transaction_no" VARCHAR(120);
CREATE INDEX "petty_cash_vouchers_company_temporary_transaction_no_idx" ON "petty_cash_vouchers"("company_id", "temporary_transaction_no");
