-- Preserve existing detail values while using the same gross amount field in both replenishments.
ALTER TABLE "petty_cash_replenishment_details" RENAME COLUMN "amount" TO "gross_amount";
ALTER TABLE "revolving_fund_replenishment_details" RENAME COLUMN "amount" TO "gross_amount";
