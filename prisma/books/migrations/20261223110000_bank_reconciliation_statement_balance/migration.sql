ALTER TABLE "bank_reconciliations"
ADD COLUMN "statement_ending_balance" DECIMAL(18, 2) NOT NULL DEFAULT 0;
