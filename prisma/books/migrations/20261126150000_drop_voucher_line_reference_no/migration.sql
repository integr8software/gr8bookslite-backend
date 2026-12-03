-- CV/DV lines no longer keep a free-text reference (decision 2026-11-26): a copied line shows the number of the
-- document its typed link points to (derived in the API as sourceReferenceNo). Manual references stay on the
-- voucher header (voucher_reference_no_snapshot, invoice_reference_no_snapshot).
ALTER TABLE "cash_voucher_details" DROP COLUMN "reference_no";
ALTER TABLE "disbursement_voucher_details" DROP COLUMN "reference_no";
