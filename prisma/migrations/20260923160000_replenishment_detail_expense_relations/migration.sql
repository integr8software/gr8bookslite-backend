ALTER TABLE "petty_cash_replenishment_details" RENAME COLUMN "disbursement_type" TO "expense_type_snapshot";
ALTER TABLE "petty_cash_replenishment_details" ALTER COLUMN "expense_type_snapshot" TYPE VARCHAR(250);
ALTER TABLE "petty_cash_replenishment_details"
  ADD COLUMN "expense_type_id" BIGINT,
  ADD COLUMN "expense_account_id" BIGINT,
  ADD COLUMN "account_code_snapshot" VARCHAR(80),
  ADD COLUMN "account_title_snapshot" VARCHAR(250);

UPDATE "petty_cash_replenishment_details" AS detail
SET "expense_type_id" = expense."id", "expense_account_id" = expense."expense_coa_id"
FROM "default_accounts" AS expense
WHERE detail."company_id" = expense."company_id"
  AND detail."expense_type_snapshot" = expense."name"
  AND expense."type" = 'EXPENSE' AND expense."deleted_at" IS NULL;
UPDATE "petty_cash_replenishment_details" AS detail
SET "account_code_snapshot" = account."account_code", "account_title_snapshot" = account."account_title"
FROM "chart_accounts" AS account WHERE detail."expense_account_id" = account."id";

ALTER TABLE "revolving_fund_replenishment_details"
  ADD COLUMN "expense_type_id" BIGINT,
  ADD COLUMN "expense_type_snapshot" VARCHAR(250),
  ADD COLUMN "expense_account_id" BIGINT,
  ADD COLUMN "account_code_snapshot" VARCHAR(80),
  ADD COLUMN "account_title_snapshot" VARCHAR(250);

UPDATE "revolving_fund_replenishment_details" AS detail
SET ("expense_type_id", "expense_type_snapshot", "expense_account_id", "account_code_snapshot", "account_title_snapshot") = (
  SELECT source."expense_type_id", source."expense_type_snapshot", source."expense_account_id",
         source."account_code_snapshot", source."account_title_snapshot"
  FROM "revolving_funds" AS fund
  JOIN "revolving_fund_details" AS source ON source."fund_id" = fund."id"
  WHERE fund."company_id" = detail."company_id"
    AND detail."revolving_fund_no" IN (fund."transaction_no", 'RF:' || fund."transaction_no")
    AND source."party_code_snapshot" IS NOT DISTINCT FROM detail."supplier_code_snapshot"
  ORDER BY source."line_number" LIMIT 1
)
WHERE detail."revolving_fund_no" IS NOT NULL;

CREATE INDEX "petty_cash_replenishment_details_expense_type_id_idx" ON "petty_cash_replenishment_details"("expense_type_id");
CREATE INDEX "petty_cash_replenishment_details_expense_account_id_idx" ON "petty_cash_replenishment_details"("expense_account_id");
CREATE INDEX "revolving_fund_replenishment_details_expense_type_id_idx" ON "revolving_fund_replenishment_details"("expense_type_id");
CREATE INDEX "revolving_fund_replenishment_details_expense_account_id_idx" ON "revolving_fund_replenishment_details"("expense_account_id");

ALTER TABLE "petty_cash_replenishment_details" ADD CONSTRAINT "petty_cash_replenishment_details_expense_type_id_fkey"
  FOREIGN KEY ("expense_type_id") REFERENCES "default_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "petty_cash_replenishment_details" ADD CONSTRAINT "petty_cash_replenishment_details_expense_account_id_fkey"
  FOREIGN KEY ("expense_account_id") REFERENCES "chart_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "revolving_fund_replenishment_details" ADD CONSTRAINT "revolving_fund_replenishment_details_expense_type_id_fkey"
  FOREIGN KEY ("expense_type_id") REFERENCES "default_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "revolving_fund_replenishment_details" ADD CONSTRAINT "revolving_fund_replenishment_details_expense_account_id_fkey"
  FOREIGN KEY ("expense_account_id") REFERENCES "chart_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
