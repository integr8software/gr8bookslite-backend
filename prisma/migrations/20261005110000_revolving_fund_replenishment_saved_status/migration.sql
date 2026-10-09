-- Preserve existing replenishments while matching Petty Cash Replenishment's status and detail amount column.
ALTER TYPE "RevolvingFundReplenishmentStatus" RENAME VALUE 'POSTED' TO 'SAVED';
ALTER TABLE "revolving_fund_replenishment_details" RENAME COLUMN "gross_amount" TO "amount";
