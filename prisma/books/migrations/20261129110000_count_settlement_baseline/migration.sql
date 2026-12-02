-- Preserve the prior posted settlements used at a count's cutoff. Existing approved snapshots remain unchanged.
ALTER TABLE "pcf_rf_count_sheets"
    ADD COLUMN "settlement_adjustment_amount" DECIMAL(18,2) NOT NULL DEFAULT 0;
