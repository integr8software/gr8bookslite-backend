-- Document referencing standard (confirmed 2026-11-26):
-- * A consuming line holds a direct FK to the source it uses (ON DELETE RESTRICT); its net payable amount is the amount consumed.
--   CV/DV source allocation tables are replaced by line columns. At most one source per line (CHECK).
-- * PCV->RFP/APV line and RFP->APV line FKs change from SET NULL to RESTRICT so a consumed source line cannot be deleted silently.
-- * JV lines can reference the Cash Advance they liquidate.
-- * Cash Advance settlement documents keep only the typed document FKs (exactly one set); document_type/document_id are dropped.
-- Written for a rebuilt database; the UPDATE ... FROM statements only carry over rows if the tables already hold data.

-- CV/DV lines: direct source columns -----------------------------------------------------------------------------
ALTER TABLE "cash_voucher_details"
  ADD COLUMN "accounts_payable_voucher_detail_id" BIGINT,
  ADD COLUMN "request_for_payment_detail_id" BIGINT,
  ADD COLUMN "cash_advance_id" BIGINT;

ALTER TABLE "disbursement_voucher_details"
  ADD COLUMN "accounts_payable_voucher_detail_id" BIGINT,
  ADD COLUMN "request_for_payment_detail_id" BIGINT,
  ADD COLUMN "cash_advance_id" BIGINT;

UPDATE "cash_voucher_details" AS d
SET "accounts_payable_voucher_detail_id" = a."accounts_payable_voucher_detail_id",
    "request_for_payment_detail_id" = a."request_for_payment_detail_id",
    "cash_advance_id" = a."cash_advance_id"
FROM (
  SELECT DISTINCT ON ("cash_voucher_detail_id") *
  FROM "cash_voucher_source_allocations"
  ORDER BY "cash_voucher_detail_id", "id"
) AS a
WHERE a."cash_voucher_detail_id" = d."id";

UPDATE "disbursement_voucher_details" AS d
SET "accounts_payable_voucher_detail_id" = a."accounts_payable_voucher_detail_id",
    "request_for_payment_detail_id" = a."request_for_payment_detail_id",
    "cash_advance_id" = a."cash_advance_id"
FROM (
  SELECT DISTINCT ON ("disbursement_voucher_detail_id") *
  FROM "disbursement_voucher_source_allocations"
  ORDER BY "disbursement_voucher_detail_id", "id"
) AS a
WHERE a."disbursement_voucher_detail_id" = d."id";

DROP TABLE "cash_voucher_source_allocations";
DROP TABLE "disbursement_voucher_source_allocations";

ALTER TABLE "cash_voucher_details"
  ADD CONSTRAINT "cash_voucher_details_apv_detail_fkey" FOREIGN KEY ("accounts_payable_voucher_detail_id") REFERENCES "accounts_payable_voucher_details"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "cash_voucher_details_rfp_detail_fkey" FOREIGN KEY ("request_for_payment_detail_id") REFERENCES "request_for_payment_details"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "cash_voucher_details_cash_advance_fkey" FOREIGN KEY ("cash_advance_id") REFERENCES "cash_advances"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "cash_voucher_details_at_most_one_source_check"
    CHECK (num_nonnulls("accounts_payable_voucher_detail_id", "request_for_payment_detail_id", "cash_advance_id") <= 1);

ALTER TABLE "disbursement_voucher_details"
  ADD CONSTRAINT "disbursement_voucher_details_apv_detail_fkey" FOREIGN KEY ("accounts_payable_voucher_detail_id") REFERENCES "accounts_payable_voucher_details"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "disbursement_voucher_details_rfp_detail_fkey" FOREIGN KEY ("request_for_payment_detail_id") REFERENCES "request_for_payment_details"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "disbursement_voucher_details_cash_advance_fkey" FOREIGN KEY ("cash_advance_id") REFERENCES "cash_advances"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "disbursement_voucher_details_at_most_one_source_check"
    CHECK (num_nonnulls("accounts_payable_voucher_detail_id", "request_for_payment_detail_id", "cash_advance_id") <= 1);

CREATE INDEX "cash_voucher_details_apv_detail_idx" ON "cash_voucher_details"("accounts_payable_voucher_detail_id");
CREATE INDEX "cash_voucher_details_rfp_detail_idx" ON "cash_voucher_details"("request_for_payment_detail_id");
CREATE INDEX "cash_voucher_details_cash_advance_idx" ON "cash_voucher_details"("cash_advance_id");
CREATE INDEX "disbursement_voucher_details_apv_detail_idx" ON "disbursement_voucher_details"("accounts_payable_voucher_detail_id");
CREATE INDEX "disbursement_voucher_details_rfp_detail_idx" ON "disbursement_voucher_details"("request_for_payment_detail_id");
CREATE INDEX "disbursement_voucher_details_cash_advance_idx" ON "disbursement_voucher_details"("cash_advance_id");

-- PCV->RFP/APV line and RFP->APV line FKs: SET NULL -> RESTRICT (PO-sourced links unchanged; PO lines are recreated on edit) ---------------------------------------------------------
ALTER TABLE "petty_cash_voucher_details" DROP CONSTRAINT "pcv_details_rfp_detail_fkey";
ALTER TABLE "petty_cash_voucher_details" ADD CONSTRAINT "pcv_details_rfp_detail_fkey" FOREIGN KEY ("request_for_payment_detail_id") REFERENCES "request_for_payment_details"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "petty_cash_voucher_details" DROP CONSTRAINT "pcv_details_apv_detail_fkey";
ALTER TABLE "petty_cash_voucher_details" ADD CONSTRAINT "pcv_details_apv_detail_fkey" FOREIGN KEY ("accounts_payable_voucher_detail_id") REFERENCES "accounts_payable_voucher_details"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "request_for_payment_details" DROP CONSTRAINT "rfp_details_apv_detail_fkey";
ALTER TABLE "request_for_payment_details" ADD CONSTRAINT "rfp_details_apv_detail_fkey" FOREIGN KEY ("accounts_payable_voucher_detail_id") REFERENCES "accounts_payable_voucher_details"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- JV lines: liquidated Cash Advance ------------------------------------------------------------------------------
ALTER TABLE "journal_voucher_details" ADD COLUMN "cash_advance_id" BIGINT;
ALTER TABLE "journal_voucher_details" ADD CONSTRAINT "jv_details_cash_advance_fkey" FOREIGN KEY ("cash_advance_id") REFERENCES "cash_advances"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "jv_details_cash_advance_idx" ON "journal_voucher_details"("cash_advance_id");

-- Cash Advance settlement documents: typed FKs only --------------------------------------------------------------
DROP INDEX "cash_advance_settlement_documents_document_type_document_id_key";
ALTER TABLE "cash_advance_settlement_documents" DROP COLUMN "document_type", DROP COLUMN "document_id";
ALTER TABLE "cash_advance_settlement_documents" ADD CONSTRAINT "cash_advance_settlement_documents_exactly_one_document_check"
  CHECK (num_nonnulls("cash_voucher_id", "disbursement_voucher_id", "official_receipt_id", "acknowledgement_receipt_id", "collection_receipt_id") = 1);
