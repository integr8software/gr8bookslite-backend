-- Services keep the revenue account (SALES) and the expense account (PURCHASES) in separate columns (decision 2026-12-14).
ALTER TABLE "services_maintenance" ALTER COLUMN "revenue_coa_id" DROP NOT NULL;
ALTER TABLE "services_maintenance" ADD COLUMN "expense_coa_id" BIGINT;

-- One-time move: purchase services stored their expense account in revenue_coa_id.
UPDATE "services_maintenance" SET "expense_coa_id" = "revenue_coa_id", "revenue_coa_id" = NULL WHERE "service_type" = 'PURCHASES';

CREATE INDEX "services_maintenance_expense_coa_id_idx" ON "services_maintenance"("expense_coa_id");

ALTER TABLE "services_maintenance" ADD CONSTRAINT "services_maintenance_expense_coa_id_fkey" FOREIGN KEY ("expense_coa_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
