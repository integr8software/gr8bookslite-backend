-- Document referencing standard, phase 1 (cash disbursement), confirmed 2026-11-26:
-- * CV/DV lines link every Copy From source through a typed FK (ON DELETE RESTRICT); at most one per line (CHECK).
--   New: Advances to Suppliers, Petty Cash Replenishment, Revolving Fund Replenishment, Journal Voucher GL line.
--   The APV link moves from the APV line to the APV header: CV/DV copy one line per APV and APV balances are kept per voucher.
-- * CV/DV headers drop the generic reference_module / reference_id; the Copy From module is derived from the line FKs
--   (or the REIMBURSEMENT settlement document). Line reference_id becomes display-only reference_no text.
-- * RFP lines drop source_module / source_record_id / source_detail_id; the typed PO line / APV line FKs remain.
-- * PCF/RF count sheet vouchers drop source_module and the polymorphic pcv_id; the typed PCV / RF FKs remain.
-- * Cash Advance release confirmations replace document_type / document_id with typed CV / DV FKs.
-- Written for a rebuilt database: generic values are not carried over into the new FKs.

-- CV/DV headers ---------------------------------------------------------------------------------------------------
DROP INDEX IF EXISTS "cash_vouchers_reference_module_id_idx";
DROP INDEX IF EXISTS "disbursement_vouchers_reference_module_id_idx";
ALTER TABLE "cash_vouchers" DROP COLUMN "reference_module", DROP COLUMN "reference_id";
ALTER TABLE "disbursement_vouchers" DROP COLUMN "reference_module", DROP COLUMN "reference_id";

-- CV/DV lines -----------------------------------------------------------------------------------------------------
ALTER TABLE "cash_voucher_details" RENAME COLUMN "reference_id" TO "reference_no";
ALTER TABLE "disbursement_voucher_details" RENAME COLUMN "reference_id" TO "reference_no";

ALTER TABLE "cash_voucher_details" DROP CONSTRAINT "cash_voucher_details_at_most_one_source_check";
ALTER TABLE "disbursement_voucher_details" DROP CONSTRAINT "disbursement_voucher_details_at_most_one_source_check";

ALTER TABLE "cash_voucher_details" DROP CONSTRAINT "cash_voucher_details_apv_detail_fkey";
ALTER TABLE "disbursement_voucher_details" DROP CONSTRAINT "disbursement_voucher_details_apv_detail_fkey";
DROP INDEX IF EXISTS "cash_voucher_details_apv_detail_idx";
DROP INDEX IF EXISTS "disbursement_voucher_details_apv_detail_idx";
ALTER TABLE "cash_voucher_details" ADD COLUMN "accounts_payable_voucher_id" BIGINT;
ALTER TABLE "disbursement_voucher_details" ADD COLUMN "accounts_payable_voucher_id" BIGINT;
UPDATE "cash_voucher_details" AS d SET "accounts_payable_voucher_id" = a."apv_id"
FROM "accounts_payable_voucher_details" AS a WHERE a."id" = d."accounts_payable_voucher_detail_id";
UPDATE "disbursement_voucher_details" AS d SET "accounts_payable_voucher_id" = a."apv_id"
FROM "accounts_payable_voucher_details" AS a WHERE a."id" = d."accounts_payable_voucher_detail_id";
ALTER TABLE "cash_voucher_details" DROP COLUMN "accounts_payable_voucher_detail_id";
ALTER TABLE "disbursement_voucher_details" DROP COLUMN "accounts_payable_voucher_detail_id";
ALTER TABLE "cash_voucher_details"
  ADD CONSTRAINT "cash_voucher_details_apv_fkey" FOREIGN KEY ("accounts_payable_voucher_id") REFERENCES "accounts_payable_vouchers"("apv_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "disbursement_voucher_details"
  ADD CONSTRAINT "disbursement_voucher_details_apv_fkey" FOREIGN KEY ("accounts_payable_voucher_id") REFERENCES "accounts_payable_vouchers"("apv_id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "cash_voucher_details_apv_idx" ON "cash_voucher_details"("accounts_payable_voucher_id");
CREATE INDEX "disbursement_voucher_details_apv_idx" ON "disbursement_voucher_details"("accounts_payable_voucher_id");

ALTER TABLE "cash_voucher_details"
  ADD COLUMN "advances_to_supplier_id" BIGINT,
  ADD COLUMN "petty_cash_replenishment_id" BIGINT,
  ADD COLUMN "revolving_fund_replenishment_id" BIGINT,
  ADD COLUMN "journal_entry_detail_id" BIGINT;
ALTER TABLE "disbursement_voucher_details"
  ADD COLUMN "advances_to_supplier_id" BIGINT,
  ADD COLUMN "petty_cash_replenishment_id" BIGINT,
  ADD COLUMN "revolving_fund_replenishment_id" BIGINT,
  ADD COLUMN "journal_entry_detail_id" BIGINT;

ALTER TABLE "cash_voucher_details"
  ADD CONSTRAINT "cash_voucher_details_ats_fkey" FOREIGN KEY ("advances_to_supplier_id") REFERENCES "advances_to_suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "cash_voucher_details_pcr_fkey" FOREIGN KEY ("petty_cash_replenishment_id") REFERENCES "petty_cash_replenishments"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "cash_voucher_details_rfr_fkey" FOREIGN KEY ("revolving_fund_replenishment_id") REFERENCES "revolving_fund_replenishments"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "cash_voucher_details_je_detail_fkey" FOREIGN KEY ("journal_entry_detail_id") REFERENCES "journal_entry_detail"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "cash_voucher_details_at_most_one_source_check" CHECK (
    num_nonnulls(
      "accounts_payable_voucher_id", "request_for_payment_detail_id", "cash_advance_id",
      "advances_to_supplier_id", "petty_cash_replenishment_id", "revolving_fund_replenishment_id", "journal_entry_detail_id"
    ) <= 1
  );
ALTER TABLE "disbursement_voucher_details"
  ADD CONSTRAINT "disbursement_voucher_details_ats_fkey" FOREIGN KEY ("advances_to_supplier_id") REFERENCES "advances_to_suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "disbursement_voucher_details_pcr_fkey" FOREIGN KEY ("petty_cash_replenishment_id") REFERENCES "petty_cash_replenishments"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "disbursement_voucher_details_rfr_fkey" FOREIGN KEY ("revolving_fund_replenishment_id") REFERENCES "revolving_fund_replenishments"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "disbursement_voucher_details_je_detail_fkey" FOREIGN KEY ("journal_entry_detail_id") REFERENCES "journal_entry_detail"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "disbursement_voucher_details_at_most_one_source_check" CHECK (
    num_nonnulls(
      "accounts_payable_voucher_id", "request_for_payment_detail_id", "cash_advance_id",
      "advances_to_supplier_id", "petty_cash_replenishment_id", "revolving_fund_replenishment_id", "journal_entry_detail_id"
    ) <= 1
  );

CREATE INDEX "cash_voucher_details_ats_idx" ON "cash_voucher_details"("advances_to_supplier_id");
CREATE INDEX "cash_voucher_details_pcr_idx" ON "cash_voucher_details"("petty_cash_replenishment_id");
CREATE INDEX "cash_voucher_details_rfr_idx" ON "cash_voucher_details"("revolving_fund_replenishment_id");
CREATE INDEX "cash_voucher_details_je_detail_idx" ON "cash_voucher_details"("journal_entry_detail_id");
CREATE INDEX "disbursement_voucher_details_ats_idx" ON "disbursement_voucher_details"("advances_to_supplier_id");
CREATE INDEX "disbursement_voucher_details_pcr_idx" ON "disbursement_voucher_details"("petty_cash_replenishment_id");
CREATE INDEX "disbursement_voucher_details_rfr_idx" ON "disbursement_voucher_details"("revolving_fund_replenishment_id");
CREATE INDEX "disbursement_voucher_details_je_detail_idx" ON "disbursement_voucher_details"("journal_entry_detail_id");

-- RFP lines -------------------------------------------------------------------------------------------------------
ALTER TABLE "request_for_payment_details" DROP CONSTRAINT IF EXISTS "request_for_payment_details_source_identity_check";
DROP INDEX IF EXISTS "request_for_payment_details_unique_source_line_idx";
DROP INDEX IF EXISTS "request_for_payment_details_source_record_idx";
ALTER TABLE "request_for_payment_details" DROP COLUMN "source_module", DROP COLUMN "source_record_id", DROP COLUMN "source_detail_id";
CREATE UNIQUE INDEX "rfp_details_request_po_entry_key" ON "request_for_payment_details"("request_for_payment_id", "purchase_order_entry_id");
CREATE UNIQUE INDEX "rfp_details_request_apv_detail_key" ON "request_for_payment_details"("request_for_payment_id", "accounts_payable_voucher_detail_id");
ALTER TABLE "request_for_payment_details" ADD CONSTRAINT "rfp_details_at_most_one_source_check"
  CHECK (num_nonnulls("purchase_order_entry_id", "accounts_payable_voucher_detail_id") <= 1);

-- PCF/RF count sheet vouchers -------------------------------------------------------------------------------------
ALTER TABLE "pcf_rf_count_sheet_vouchers" DROP COLUMN "source_module", DROP COLUMN "pcv_id";
ALTER TABLE "pcf_rf_count_sheet_vouchers" ADD CONSTRAINT "pcf_rf_count_sheet_vouchers_at_most_one_source_check"
  CHECK (num_nonnulls("petty_cash_voucher_id", "revolving_fund_id") <= 1);

-- Cash Advance release confirmations ------------------------------------------------------------------------------
DROP INDEX IF EXISTS "cash_advance_release_confirmations_document_type_document_i_key";
ALTER TABLE "cash_advance_release_confirmations" DROP COLUMN "document_type", DROP COLUMN "document_id";
ALTER TABLE "cash_advance_release_confirmations"
  ADD COLUMN "cash_voucher_id" BIGINT,
  ADD COLUMN "disbursement_voucher_id" BIGINT;
ALTER TABLE "cash_advance_release_confirmations"
  ADD CONSTRAINT "ca_release_confirmations_cv_fkey" FOREIGN KEY ("cash_voucher_id") REFERENCES "cash_vouchers"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "ca_release_confirmations_dv_fkey" FOREIGN KEY ("disbursement_voucher_id") REFERENCES "disbursement_vouchers"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "ca_release_confirmations_exactly_one_voucher_check" CHECK (num_nonnulls("cash_voucher_id", "disbursement_voucher_id") = 1);
CREATE UNIQUE INDEX "ca_release_confirmations_cv_ca_key" ON "cash_advance_release_confirmations"("cash_voucher_id", "cash_advance_id");
CREATE UNIQUE INDEX "ca_release_confirmations_dv_ca_key" ON "cash_advance_release_confirmations"("disbursement_voucher_id", "cash_advance_id");
