ALTER TABLE "petty_cash_replenishment_details" RENAME COLUMN "net_amount" TO "net_of_vat_amount";
ALTER TABLE "petty_cash_replenishment_details" RENAME COLUMN "ewt_id" TO "atc_id";
ALTER TABLE "petty_cash_replenishment_details" RENAME COLUMN "ewt_percent" TO "atc_rate";
ALTER TABLE "petty_cash_replenishment_details" RENAME COLUMN "ewt_amount" TO "atc_amount";
ALTER INDEX "petty_cash_replenishment_details_ewt_id_idx" RENAME TO "petty_cash_replenishment_details_atc_id_idx";
ALTER TABLE "petty_cash_replenishment_details" RENAME CONSTRAINT "petty_cash_replenishment_details_ewt_id_fkey" TO "petty_cash_replenishment_details_atc_id_fkey";

ALTER TABLE "revolving_fund_replenishment_details" RENAME COLUMN "net_amount" TO "net_of_vat_amount";
ALTER TABLE "revolving_fund_replenishment_details" RENAME COLUMN "ewt_id" TO "atc_id";
ALTER TABLE "revolving_fund_replenishment_details" RENAME COLUMN "ewt_percent" TO "atc_rate";
ALTER TABLE "revolving_fund_replenishment_details" RENAME COLUMN "ewt_amount" TO "atc_amount";
ALTER INDEX "revolving_fund_replenishment_details_ewt_id_idx" RENAME TO "revolving_fund_replenishment_details_atc_id_idx";
ALTER TABLE "revolving_fund_replenishment_details" RENAME CONSTRAINT "revolving_fund_replenishment_details_ewt_id_fkey" TO "revolving_fund_replenishment_details_atc_id_fkey";
