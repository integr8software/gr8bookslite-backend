-- Request for Payment line columns follow the Petty Cash Voucher naming and keep tax code snapshots.
-- RFP has no production data yet; renames keep any existing values.

-- Match Petty Cash Voucher detail naming.
ALTER TABLE "request_for_payment_details" RENAME COLUMN "atc_percent" TO "atc_rate";
ALTER TABLE "request_for_payment_details" RENAME COLUMN "total_amount" TO "net_payable_amount";

-- Snapshot the VAT and EWT codes used on the line (same names as Journal Voucher details).
ALTER TABLE "request_for_payment_details" ADD COLUMN "vat_type_snapshot" VARCHAR(100);
ALTER TABLE "request_for_payment_details" ADD COLUMN "atc_snapshot" VARCHAR(100);

UPDATE "request_for_payment_details" d SET "vat_type_snapshot" = t."tax_code"
FROM "taxes" t WHERE t."id" = d."vat_type_id";
UPDATE "request_for_payment_details" d SET "atc_snapshot" = COALESCE(t."official_atc_code", t."tax_code")
FROM "taxes" t WHERE t."id" = d."atc_id";

-- Ref Type / Ref Number are replaced by source_module and source_transaction_no_snapshot (Copy From).
ALTER TABLE "request_for_payment_details" DROP COLUMN "ref_type";
ALTER TABLE "request_for_payment_details" DROP COLUMN "ref_number";
