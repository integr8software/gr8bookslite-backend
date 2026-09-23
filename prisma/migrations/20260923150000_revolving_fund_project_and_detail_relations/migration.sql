ALTER TABLE "revolving_funds" ADD COLUMN "project_id" BIGINT;
ALTER TABLE "revolving_funds" RENAME COLUMN "project_code" TO "project_code_snapshot";
ALTER TABLE "revolving_funds" RENAME COLUMN "project_name" TO "project_name_snapshot";
UPDATE "revolving_funds" AS fund SET "project_id" = project."id"
FROM "project_maintenance" AS project
WHERE fund."company_id" = project."company_id" AND fund."project_code_snapshot" = project."project_code";
UPDATE "revolving_funds" AS fund SET "project_id" = project."id"
FROM "project_maintenance" AS project
WHERE fund."project_id" IS NULL AND fund."company_id" = project."company_id"
  AND fund."project_name_snapshot" = project."project_name";
CREATE INDEX "revolving_funds_project_id_idx" ON "revolving_funds"("project_id");
ALTER TABLE "revolving_funds" ADD CONSTRAINT "revolving_funds_project_id_fkey"
  FOREIGN KEY ("project_id") REFERENCES "project_maintenance"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "revolving_funds" DROP CONSTRAINT IF EXISTS "revolving_funds_credit_account_id_fkey";
ALTER TABLE "revolving_funds" DROP COLUMN "credit_account_id", DROP COLUMN "account_code_snapshot", DROP COLUMN "account_title_snapshot";

ALTER TABLE "revolving_fund_replenishments" ADD COLUMN "project_id" BIGINT;
ALTER TABLE "revolving_fund_replenishments" RENAME COLUMN "project_code" TO "project_code_snapshot";
ALTER TABLE "revolving_fund_replenishments" RENAME COLUMN "project_name" TO "project_name_snapshot";
UPDATE "revolving_fund_replenishments" AS replenishment SET "project_id" = project."id"
FROM "project_maintenance" AS project
WHERE replenishment."company_id" = project."company_id" AND replenishment."project_code_snapshot" = project."project_code";
UPDATE "revolving_fund_replenishments" AS replenishment SET "project_id" = project."id"
FROM "project_maintenance" AS project
WHERE replenishment."project_id" IS NULL AND replenishment."company_id" = project."company_id"
  AND replenishment."project_name_snapshot" = project."project_name";
CREATE INDEX "revolving_fund_replenishments_project_id_idx" ON "revolving_fund_replenishments"("project_id");
ALTER TABLE "revolving_fund_replenishments" ADD CONSTRAINT "revolving_fund_replenishments_project_id_fkey"
  FOREIGN KEY ("project_id") REFERENCES "project_maintenance"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "revolving_fund_replenishments" DROP CONSTRAINT IF EXISTS "revolving_fund_replenishments_credit_account_id_fkey";
ALTER TABLE "revolving_fund_replenishments" DROP COLUMN "credit_account_id", DROP COLUMN "account_code_snapshot", DROP COLUMN "account_title_snapshot";

ALTER TABLE "revolving_fund_details" RENAME COLUMN "disburse_amount" TO "net_payable_amount";
ALTER TABLE "revolving_fund_details" RENAME COLUMN "expense_type" TO "expense_type_snapshot";
ALTER TABLE "revolving_fund_details" RENAME COLUMN "supplier_code_snapshot" TO "party_code_snapshot";
ALTER TABLE "revolving_fund_details" RENAME COLUMN "supplier_name_snapshot" TO "party_name_snapshot";
ALTER TABLE "revolving_fund_details" ALTER COLUMN "expense_type_snapshot" TYPE VARCHAR(250);
ALTER TABLE "revolving_fund_details" ADD COLUMN "expense_type_id" BIGINT, ADD COLUMN "expense_account_id" BIGINT,
  ADD COLUMN "account_code_snapshot" VARCHAR(80), ADD COLUMN "account_title_snapshot" VARCHAR(250);
UPDATE "revolving_fund_details" SET "gross_amount" = "amount" WHERE "gross_amount" = 0 AND "amount" <> 0;
UPDATE "revolving_fund_details" AS detail SET "expense_type_id" = expense."id", "expense_account_id" = expense."expense_coa_id"
FROM "default_accounts" AS expense
WHERE detail."company_id" = expense."company_id" AND detail."expense_type_snapshot" = expense."name" AND expense."type" = 'EXPENSE' AND expense."deleted_at" IS NULL;
UPDATE "revolving_fund_details" AS detail SET "account_code_snapshot" = account."account_code", "account_title_snapshot" = account."account_title"
FROM "chart_accounts" AS account WHERE detail."expense_account_id" = account."id";
UPDATE "revolving_fund_details" SET "particulars" = "remarks" WHERE ("particulars" IS NULL OR "particulars" = '') AND "remarks" IS NOT NULL;
ALTER TABLE "revolving_fund_details" DROP COLUMN "amount", DROP COLUMN "or_no", DROP COLUMN "tin_no", DROP COLUMN "remarks";
CREATE INDEX "revolving_fund_details_expense_type_id_idx" ON "revolving_fund_details"("expense_type_id");
CREATE INDEX "revolving_fund_details_expense_account_id_idx" ON "revolving_fund_details"("expense_account_id");
ALTER TABLE "revolving_fund_details" ADD CONSTRAINT "revolving_fund_details_expense_type_id_fkey"
  FOREIGN KEY ("expense_type_id") REFERENCES "default_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "revolving_fund_details" ADD CONSTRAINT "revolving_fund_details_expense_account_id_fkey"
  FOREIGN KEY ("expense_account_id") REFERENCES "chart_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "revolving_fund_replenishment_details" DROP CONSTRAINT IF EXISTS "revolving_fund_replenishment_details_party_id_fkey";
DROP INDEX IF EXISTS "revolving_fund_replenishment_details_party_id_idx";
ALTER TABLE "revolving_fund_replenishment_details" RENAME COLUMN "party_id" TO "supplier_party_id";
ALTER TABLE "revolving_fund_replenishment_details" RENAME COLUMN "amount" TO "gross_amount";
ALTER TABLE "revolving_fund_replenishment_details" RENAME COLUMN "disburse_amount" TO "net_payable_amount";
ALTER TABLE "revolving_fund_replenishment_details" ADD COLUMN "custodian_party_id" BIGINT,
  ADD COLUMN "custodian_code_snapshot" VARCHAR(80), ADD COLUMN "custodian_name_snapshot" VARCHAR(255);
UPDATE "revolving_fund_replenishment_details" AS detail
SET "custodian_party_id" = fund."party_id", "custodian_code_snapshot" = fund."party_code_snapshot", "custodian_name_snapshot" = fund."party_name_snapshot"
FROM "revolving_funds" AS fund
WHERE detail."company_id" = fund."company_id" AND REPLACE(detail."revolving_fund_no", 'RF:', '') = fund."transaction_no";
UPDATE "revolving_fund_replenishment_details" AS detail SET "supplier_party_id" = party."id"
FROM "parties" AS party
WHERE detail."supplier_party_id" IS NULL AND detail."company_id" = party."company_id"
  AND detail."supplier_code_snapshot" = party."party_code_no" AND party."deleted_at" IS NULL;
UPDATE "revolving_fund_replenishment_details" SET "particulars" = "remarks" WHERE ("particulars" IS NULL OR "particulars" = '') AND "remarks" IS NOT NULL;
ALTER TABLE "revolving_fund_replenishment_details" DROP COLUMN "remarks";
CREATE INDEX "revolving_fund_replenishment_details_custodian_party_id_idx" ON "revolving_fund_replenishment_details"("custodian_party_id");
CREATE INDEX "revolving_fund_replenishment_details_supplier_party_id_idx" ON "revolving_fund_replenishment_details"("supplier_party_id");
ALTER TABLE "revolving_fund_replenishment_details" ADD CONSTRAINT "revolving_fund_replenishment_details_custodian_party_id_fkey"
  FOREIGN KEY ("custodian_party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "revolving_fund_replenishment_details" ADD CONSTRAINT "revolving_fund_replenishment_details_supplier_party_id_fkey"
  FOREIGN KEY ("supplier_party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;
