ALTER TABLE "sales_quotation_entries"
    ADD COLUMN "ewt_rate" DECIMAL(9,4) NOT NULL DEFAULT 0;

ALTER TABLE "sales_order_entries"
    ADD COLUMN "ewt_rate" DECIMAL(9,4) NOT NULL DEFAULT 0;

-- Preserve the withholding amounts already stored on existing entries by
-- translating each amount to its equivalent rate against the saved net of VAT.
UPDATE "sales_quotation_entries"
SET "ewt_rate" = ROUND(("ewt_amount" * 100) / "net_of_vat_amount", 4)
WHERE "net_of_vat_amount" > 0 AND "ewt_amount" > 0;

UPDATE "sales_order_entries"
SET "ewt_rate" = ROUND(("ewt_amount" * 100) / "net_of_vat_amount", 4)
WHERE "net_of_vat_amount" > 0 AND "ewt_amount" > 0;
