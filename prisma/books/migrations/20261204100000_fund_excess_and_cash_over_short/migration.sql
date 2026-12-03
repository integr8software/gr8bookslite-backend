-- Decision 2026-12-02 (Petty Cash QA): configured Cash Over and Short account per fund, and retention of recognized overage.
ALTER TABLE "funds" ADD COLUMN "cash_over_short_account_id" BIGINT;
ALTER TABLE "funds" ADD CONSTRAINT "funds_cash_over_short_account_id_fkey" FOREIGN KEY ("cash_over_short_account_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "pcf_rf_count_sheets" ADD COLUMN "retained_excess_amount" DECIMAL(18,2) NOT NULL DEFAULT 0;
ALTER TABLE "pcf_rf_count_sheets" ADD COLUMN "retained_at" TIMESTAMPTZ(6);
ALTER TABLE "pcf_rf_count_sheets" ADD COLUMN "retained_by_user_id" INTEGER;
ALTER TABLE "pcf_rf_count_sheets" ADD COLUMN "retention_remarks" VARCHAR(500);
