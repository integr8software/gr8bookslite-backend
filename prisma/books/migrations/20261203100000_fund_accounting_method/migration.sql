-- Fund accounting method (decision 2026-12-01). Additive only.
-- Existing funds default to IMPREST: before this migration no code path wrote a PCV/RF journal,
-- so every existing fund recognized expenses only through the replenishment CV/DV (imprest behaviour).
CREATE TYPE "FundAccountingMethod" AS ENUM ('IMPREST', 'FLUCTUATING');

ALTER TABLE "funds"
    ADD COLUMN "accounting_method" "FundAccountingMethod" NOT NULL DEFAULT 'IMPREST';
