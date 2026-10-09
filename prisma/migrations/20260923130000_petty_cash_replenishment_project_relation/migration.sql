ALTER TABLE "petty_cash_replenishments" ADD COLUMN "project_id" BIGINT;
ALTER TABLE "petty_cash_replenishments" RENAME COLUMN "project_code" TO "project_code_snapshot";
ALTER TABLE "petty_cash_replenishments" RENAME COLUMN "project_name" TO "project_name_snapshot";

UPDATE "petty_cash_replenishments" AS replenishment
SET "project_id" = project."id"
FROM "project_maintenance" AS project
WHERE replenishment."company_id" = project."company_id"
  AND replenishment."project_code_snapshot" = project."project_code"
  AND replenishment."project_code_snapshot" IS NOT NULL;

CREATE INDEX "petty_cash_replenishments_project_id_idx" ON "petty_cash_replenishments"("project_id");
ALTER TABLE "petty_cash_replenishments" ADD CONSTRAINT "petty_cash_replenishments_project_id_fkey"
  FOREIGN KEY ("project_id") REFERENCES "project_maintenance"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "petty_cash_replenishments" DROP CONSTRAINT IF EXISTS "petty_cash_replenishments_credit_account_id_fkey";
ALTER TABLE "petty_cash_replenishments"
  DROP COLUMN "credit_account_id",
  DROP COLUMN "account_code_snapshot",
  DROP COLUMN "account_title_snapshot";
