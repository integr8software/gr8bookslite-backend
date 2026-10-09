-- Keep existing revolving fund records while aligning their status with Petty Cash Voucher.
ALTER TYPE "RevolvingFundStatus" RENAME VALUE 'POSTED' TO 'SAVED';

-- Align Revolving Fund detail storage with Petty Cash Voucher without losing existing amounts or tax IDs.
ALTER TABLE "revolving_fund_details" RENAME COLUMN "net_amount" TO "net_of_vat_amount";
ALTER TABLE "revolving_fund_details" RENAME COLUMN "ewt_id" TO "atc_id";
ALTER TABLE "revolving_fund_details" RENAME COLUMN "ewt_percent" TO "atc_rate";
ALTER TABLE "revolving_fund_details" RENAME COLUMN "ewt_amount" TO "atc_amount";
ALTER INDEX "revolving_fund_details_ewt_id_idx" RENAME TO "revolving_fund_details_atc_id_idx";
ALTER TABLE "revolving_fund_details" RENAME CONSTRAINT "revolving_fund_details_ewt_id_fkey" TO "revolving_fund_details_atc_id_fkey";
