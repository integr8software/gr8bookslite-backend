-- The existing cash_over_short_account_id continues to hold the Cash Over account.
-- No historical account assignments or journals are rewritten.
ALTER TABLE "funds" ADD COLUMN "cash_short_account_id" BIGINT;
ALTER TABLE "funds" ADD CONSTRAINT "funds_cash_short_account_id_fkey"
  FOREIGN KEY ("cash_short_account_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
