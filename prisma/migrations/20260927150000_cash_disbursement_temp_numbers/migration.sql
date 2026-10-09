ALTER TABLE "cash_advances" ADD COLUMN "temporary_transaction_no" VARCHAR(120);
CREATE INDEX "cash_advances_company_temporary_transaction_no_idx"
  ON "cash_advances"("company_id", "temporary_transaction_no");

ALTER TABLE "petty_cash_replenishments" ADD COLUMN "temporary_transaction_no" VARCHAR(120);
CREATE INDEX "petty_cash_replenishments_company_temporary_transaction_no_idx"
  ON "petty_cash_replenishments"("company_id", "temporary_transaction_no");

ALTER TABLE "revolving_funds" ADD COLUMN "temporary_transaction_no" VARCHAR(120);
CREATE INDEX "revolving_funds_company_temporary_transaction_no_idx"
  ON "revolving_funds"("company_id", "temporary_transaction_no");

ALTER TABLE "revolving_fund_replenishments" ADD COLUMN "temporary_transaction_no" VARCHAR(120);
CREATE INDEX "rfr_company_temp_transaction_no_idx"
  ON "revolving_fund_replenishments"("company_id", "temporary_transaction_no");

ALTER TABLE "requests_for_payment" ADD COLUMN "temporary_transaction_no" VARCHAR(120);
CREATE INDEX "rfp_company_temp_transaction_no_idx"
  ON "requests_for_payment"("company_id", "temporary_transaction_no");

ALTER TABLE "advances_to_suppliers" ADD COLUMN "temporary_transaction_no" VARCHAR(120);
CREATE INDEX "advances_to_suppliers_company_temporary_transaction_no_idx"
  ON "advances_to_suppliers"("company_id", "temporary_transaction_no");

ALTER TABLE "requests_for_payment" RENAME COLUMN "project_code" TO "project_code_snapshot";
ALTER TABLE "requests_for_payment" RENAME COLUMN "project_name" TO "project_name_snapshot";
ALTER TABLE "requests_for_payment" ADD COLUMN "project_id" BIGINT;
ALTER TABLE "requests_for_payment"
  ADD CONSTRAINT "requests_for_payment_project_id_fkey"
  FOREIGN KEY ("project_id") REFERENCES "project_maintenance"("id") ON DELETE SET NULL ON UPDATE CASCADE;
UPDATE "requests_for_payment" AS request
SET "project_id" = project."id"
FROM "project_maintenance" AS project
WHERE request."project_id" IS NULL
  AND request."project_code_snapshot" = project."project_code"
  AND request."company_id" = project."company_id";
CREATE INDEX "requests_for_payment_project_id_idx" ON "requests_for_payment"("project_id");

ALTER TABLE "cash_advance_details"
  ADD CONSTRAINT "cash_advance_details_party_id_fkey"
  FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "requests_for_payment"
  ADD CONSTRAINT "requests_for_payment_branch_unit_id_fkey"
  FOREIGN KEY ("branch_unit_id") REFERENCES "company_units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "requests_for_payment"
  ADD CONSTRAINT "requests_for_payment_party_id_fkey"
  FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "requests_for_payment"
  ADD CONSTRAINT "requests_for_payment_bank_id_fkey"
  FOREIGN KEY ("bank_id") REFERENCES "bank_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "requests_for_payment"
  ADD CONSTRAINT "requests_for_payment_responsibility_center_id_fkey"
  FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "request_for_payment_details"
  ADD CONSTRAINT "request_for_payment_details_branch_unit_id_fkey"
  FOREIGN KEY ("branch_unit_id") REFERENCES "company_units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "request_for_payment_details"
  ADD CONSTRAINT "request_for_payment_details_responsibility_center_id_fkey"
  FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "requests_for_payment_party_id_idx" ON "requests_for_payment"("party_id");
CREATE INDEX "requests_for_payment_responsibility_center_id_idx" ON "requests_for_payment"("responsibility_center_id");
CREATE INDEX "requests_for_payment_bank_id_idx" ON "requests_for_payment"("bank_id");
CREATE INDEX "request_for_payment_details_responsibility_center_id_idx"
  ON "request_for_payment_details"("responsibility_center_id");
