-- Copy From links by id (item 6) and APV detail Gross Amount (item 5).
-- Every copy-from source gets its own nullable foreign key (ON DELETE SET NULL); reference-number
-- columns stay as display snapshots. Backfills link existing rows only when exactly one source matches.

-- AlterTable
ALTER TABLE "cash_vouchers" ADD COLUMN     "accounts_payable_voucher_id" BIGINT,
ADD COLUMN     "advances_to_supplier_id" BIGINT,
ADD COLUMN     "cash_advance_id" BIGINT,
ADD COLUMN     "petty_cash_replenishment_id" BIGINT,
ADD COLUMN     "revolving_fund_replenishment_id" BIGINT;

-- AlterTable
ALTER TABLE "disbursement_vouchers" ADD COLUMN     "accounts_payable_voucher_id" BIGINT,
ADD COLUMN     "advances_to_supplier_id" BIGINT,
ADD COLUMN     "cash_advance_id" BIGINT,
ADD COLUMN     "petty_cash_replenishment_id" BIGINT,
ADD COLUMN     "revolving_fund_replenishment_id" BIGINT;

-- AlterTable
ALTER TABLE "petty_cash_voucher_details" ADD COLUMN     "accounts_payable_voucher_detail_id" BIGINT,
ADD COLUMN     "accounts_payable_voucher_id" BIGINT,
ADD COLUMN     "request_for_payment_detail_id" BIGINT,
ADD COLUMN     "request_for_payment_id" BIGINT;

-- AlterTable
ALTER TABLE "pcf_rf_count_sheet_vouchers" ADD COLUMN     "petty_cash_voucher_id" BIGINT,
ADD COLUMN     "revolving_fund_id" BIGINT;

-- AlterTable
ALTER TABLE "request_for_payment_details" ADD COLUMN     "accounts_payable_voucher_detail_id" BIGINT,
ADD COLUMN     "accounts_payable_voucher_id" BIGINT,
ADD COLUMN     "purchase_order_entry_id" BIGINT,
ADD COLUMN     "purchase_order_id" BIGINT;

-- AlterTable
ALTER TABLE "journal_voucher_details" ADD COLUMN     "cash_voucher_id" BIGINT,
ADD COLUMN     "disbursement_voucher_id" BIGINT;

-- AlterTable
ALTER TABLE "accounts_payable_vouchers" ADD COLUMN     "purchase_order_id" BIGINT;

-- AlterTable
ALTER TABLE "accounts_payable_voucher_details" ADD COLUMN     "gross_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
ADD COLUMN     "purchase_order_entry_id" BIGINT;

-- AlterTable
ALTER TABLE "advances_to_suppliers" ADD COLUMN     "purchase_order_id" BIGINT;

-- AlterTable
ALTER TABLE "official_receipts" ADD COLUMN     "service_invoice_id" BIGINT;

-- AlterTable
ALTER TABLE "collection_receipt_details" ADD COLUMN     "billing_id" BIGINT,
ADD COLUMN     "billing_invoice_id" BIGINT,
ADD COLUMN     "billing_statement_id" BIGINT,
ADD COLUMN     "sales_invoice_id" BIGINT,
ADD COLUMN     "service_invoice_id" BIGINT;

-- AlterTable
ALTER TABLE "acknowledgement_receipts" ADD COLUMN     "service_invoice_id" BIGINT;

-- AlterTable
ALTER TABLE "provisional_receipts" ADD COLUMN     "service_invoice_id" BIGINT;

-- CreateIndex
CREATE INDEX "cash_vouchers_apv_idx" ON "cash_vouchers"("accounts_payable_voucher_id");

-- CreateIndex
CREATE INDEX "cash_vouchers_ats_idx" ON "cash_vouchers"("advances_to_supplier_id");

-- CreateIndex
CREATE INDEX "cash_vouchers_cash_advance_idx" ON "cash_vouchers"("cash_advance_id");

-- CreateIndex
CREATE INDEX "cash_vouchers_pcr_idx" ON "cash_vouchers"("petty_cash_replenishment_id");

-- CreateIndex
CREATE INDEX "cash_vouchers_rfr_idx" ON "cash_vouchers"("revolving_fund_replenishment_id");

-- CreateIndex
CREATE INDEX "disbursement_vouchers_apv_idx" ON "disbursement_vouchers"("accounts_payable_voucher_id");

-- CreateIndex
CREATE INDEX "disbursement_vouchers_ats_idx" ON "disbursement_vouchers"("advances_to_supplier_id");

-- CreateIndex
CREATE INDEX "disbursement_vouchers_cash_advance_idx" ON "disbursement_vouchers"("cash_advance_id");

-- CreateIndex
CREATE INDEX "disbursement_vouchers_pcr_idx" ON "disbursement_vouchers"("petty_cash_replenishment_id");

-- CreateIndex
CREATE INDEX "disbursement_vouchers_rfr_idx" ON "disbursement_vouchers"("revolving_fund_replenishment_id");

-- CreateIndex
CREATE INDEX "pcv_details_rfp_idx" ON "petty_cash_voucher_details"("request_for_payment_id");

-- CreateIndex
CREATE INDEX "pcv_details_rfp_detail_idx" ON "petty_cash_voucher_details"("request_for_payment_detail_id");

-- CreateIndex
CREATE INDEX "pcv_details_apv_idx" ON "petty_cash_voucher_details"("accounts_payable_voucher_id");

-- CreateIndex
CREATE INDEX "pcv_details_apv_detail_idx" ON "petty_cash_voucher_details"("accounts_payable_voucher_detail_id");

-- CreateIndex
CREATE INDEX "pcf_rf_count_sheet_vouchers_pcv_idx" ON "pcf_rf_count_sheet_vouchers"("petty_cash_voucher_id");

-- CreateIndex
CREATE INDEX "pcf_rf_count_sheet_vouchers_rf_idx" ON "pcf_rf_count_sheet_vouchers"("revolving_fund_id");

-- CreateIndex
CREATE INDEX "rfp_details_purchase_order_idx" ON "request_for_payment_details"("purchase_order_id");

-- CreateIndex
CREATE INDEX "rfp_details_po_entry_idx" ON "request_for_payment_details"("purchase_order_entry_id");

-- CreateIndex
CREATE INDEX "rfp_details_apv_idx" ON "request_for_payment_details"("accounts_payable_voucher_id");

-- CreateIndex
CREATE INDEX "rfp_details_apv_detail_idx" ON "request_for_payment_details"("accounts_payable_voucher_detail_id");

-- CreateIndex
CREATE INDEX "jv_details_cash_voucher_idx" ON "journal_voucher_details"("cash_voucher_id");

-- CreateIndex
CREATE INDEX "jv_details_disbursement_voucher_idx" ON "journal_voucher_details"("disbursement_voucher_id");

-- CreateIndex
CREATE INDEX "ap_vouchers_purchase_order_idx" ON "accounts_payable_vouchers"("purchase_order_id");

-- CreateIndex
CREATE INDEX "ap_voucher_details_po_entry_idx" ON "accounts_payable_voucher_details"("purchase_order_entry_id");

-- CreateIndex
CREATE INDEX "advances_to_suppliers_purchase_order_idx" ON "advances_to_suppliers"("purchase_order_id");

-- CreateIndex
CREATE INDEX "official_receipts_service_invoice_idx" ON "official_receipts"("service_invoice_id");

-- CreateIndex
CREATE INDEX "cr_details_billing_idx" ON "collection_receipt_details"("billing_id");

-- CreateIndex
CREATE INDEX "cr_details_billing_invoice_idx" ON "collection_receipt_details"("billing_invoice_id");

-- CreateIndex
CREATE INDEX "cr_details_billing_statement_idx" ON "collection_receipt_details"("billing_statement_id");

-- CreateIndex
CREATE INDEX "cr_details_service_invoice_idx" ON "collection_receipt_details"("service_invoice_id");

-- CreateIndex
CREATE INDEX "cr_details_sales_invoice_idx" ON "collection_receipt_details"("sales_invoice_id");

-- CreateIndex
CREATE INDEX "acknowledgement_receipts_service_invoice_idx" ON "acknowledgement_receipts"("service_invoice_id");

-- CreateIndex
CREATE INDEX "provisional_receipts_service_invoice_idx" ON "provisional_receipts"("service_invoice_id");

-- AddForeignKey
ALTER TABLE "cash_vouchers" ADD CONSTRAINT "cash_vouchers_apv_fkey" FOREIGN KEY ("accounts_payable_voucher_id") REFERENCES "accounts_payable_vouchers"("apv_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_vouchers" ADD CONSTRAINT "cash_vouchers_ats_fkey" FOREIGN KEY ("advances_to_supplier_id") REFERENCES "advances_to_suppliers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_vouchers" ADD CONSTRAINT "cash_vouchers_cash_advance_fkey" FOREIGN KEY ("cash_advance_id") REFERENCES "cash_advances"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_vouchers" ADD CONSTRAINT "cash_vouchers_pcr_fkey" FOREIGN KEY ("petty_cash_replenishment_id") REFERENCES "petty_cash_replenishments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_vouchers" ADD CONSTRAINT "cash_vouchers_rfr_fkey" FOREIGN KEY ("revolving_fund_replenishment_id") REFERENCES "revolving_fund_replenishments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disbursement_vouchers" ADD CONSTRAINT "disbursement_vouchers_apv_fkey" FOREIGN KEY ("accounts_payable_voucher_id") REFERENCES "accounts_payable_vouchers"("apv_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disbursement_vouchers" ADD CONSTRAINT "disbursement_vouchers_ats_fkey" FOREIGN KEY ("advances_to_supplier_id") REFERENCES "advances_to_suppliers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disbursement_vouchers" ADD CONSTRAINT "disbursement_vouchers_cash_advance_fkey" FOREIGN KEY ("cash_advance_id") REFERENCES "cash_advances"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disbursement_vouchers" ADD CONSTRAINT "disbursement_vouchers_pcr_fkey" FOREIGN KEY ("petty_cash_replenishment_id") REFERENCES "petty_cash_replenishments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disbursement_vouchers" ADD CONSTRAINT "disbursement_vouchers_rfr_fkey" FOREIGN KEY ("revolving_fund_replenishment_id") REFERENCES "revolving_fund_replenishments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_voucher_details" ADD CONSTRAINT "pcv_details_rfp_fkey" FOREIGN KEY ("request_for_payment_id") REFERENCES "requests_for_payment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_voucher_details" ADD CONSTRAINT "pcv_details_rfp_detail_fkey" FOREIGN KEY ("request_for_payment_detail_id") REFERENCES "request_for_payment_details"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_voucher_details" ADD CONSTRAINT "pcv_details_apv_fkey" FOREIGN KEY ("accounts_payable_voucher_id") REFERENCES "accounts_payable_vouchers"("apv_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_voucher_details" ADD CONSTRAINT "pcv_details_apv_detail_fkey" FOREIGN KEY ("accounts_payable_voucher_detail_id") REFERENCES "accounts_payable_voucher_details"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pcf_rf_count_sheet_vouchers" ADD CONSTRAINT "pcf_rf_count_sheet_vouchers_pcv_fkey" FOREIGN KEY ("petty_cash_voucher_id") REFERENCES "petty_cash_vouchers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pcf_rf_count_sheet_vouchers" ADD CONSTRAINT "pcf_rf_count_sheet_vouchers_rf_fkey" FOREIGN KEY ("revolving_fund_id") REFERENCES "revolving_funds"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_for_payment_details" ADD CONSTRAINT "rfp_details_purchase_order_fkey" FOREIGN KEY ("purchase_order_id") REFERENCES "purchase_order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_for_payment_details" ADD CONSTRAINT "rfp_details_po_entry_fkey" FOREIGN KEY ("purchase_order_entry_id") REFERENCES "purchase_order_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_for_payment_details" ADD CONSTRAINT "rfp_details_apv_fkey" FOREIGN KEY ("accounts_payable_voucher_id") REFERENCES "accounts_payable_vouchers"("apv_id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_for_payment_details" ADD CONSTRAINT "rfp_details_apv_detail_fkey" FOREIGN KEY ("accounts_payable_voucher_detail_id") REFERENCES "accounts_payable_voucher_details"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_voucher_details" ADD CONSTRAINT "jv_details_cash_voucher_fkey" FOREIGN KEY ("cash_voucher_id") REFERENCES "cash_vouchers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_voucher_details" ADD CONSTRAINT "jv_details_disbursement_voucher_fkey" FOREIGN KEY ("disbursement_voucher_id") REFERENCES "disbursement_vouchers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounts_payable_vouchers" ADD CONSTRAINT "ap_vouchers_purchase_order_fkey" FOREIGN KEY ("purchase_order_id") REFERENCES "purchase_order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounts_payable_voucher_details" ADD CONSTRAINT "ap_voucher_details_po_entry_fkey" FOREIGN KEY ("purchase_order_entry_id") REFERENCES "purchase_order_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "advances_to_suppliers" ADD CONSTRAINT "advances_to_suppliers_purchase_order_fkey" FOREIGN KEY ("purchase_order_id") REFERENCES "purchase_order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "official_receipts" ADD CONSTRAINT "official_receipts_service_invoice_fkey" FOREIGN KEY ("service_invoice_id") REFERENCES "service_invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collection_receipt_details" ADD CONSTRAINT "cr_details_billing_fkey" FOREIGN KEY ("billing_id") REFERENCES "billings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collection_receipt_details" ADD CONSTRAINT "cr_details_billing_invoice_fkey" FOREIGN KEY ("billing_invoice_id") REFERENCES "billing_invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collection_receipt_details" ADD CONSTRAINT "cr_details_billing_statement_fkey" FOREIGN KEY ("billing_statement_id") REFERENCES "billing_statements"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collection_receipt_details" ADD CONSTRAINT "cr_details_service_invoice_fkey" FOREIGN KEY ("service_invoice_id") REFERENCES "service_invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collection_receipt_details" ADD CONSTRAINT "cr_details_sales_invoice_fkey" FOREIGN KEY ("sales_invoice_id") REFERENCES "sales_invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acknowledgement_receipts" ADD CONSTRAINT "acknowledgement_receipts_service_invoice_fkey" FOREIGN KEY ("service_invoice_id") REFERENCES "service_invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "provisional_receipts" ADD CONSTRAINT "provisional_receipts_service_invoice_fkey" FOREIGN KEY ("service_invoice_id") REFERENCES "service_invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Backfill: APV detail amounts. "amount" was the computed gross; it is now the entered Amount.
-- Under Gross Up the entered amount is the amount after EWT (total amount due).
UPDATE "accounts_payable_voucher_details" SET "gross_amount" = "amount";
UPDATE "accounts_payable_voucher_details" SET "amount" = "total_amount_due" WHERE "atc_treatment" = 'Gross Up';

-- Backfill: Request for Payment lines already store the copied source by id.
UPDATE "request_for_payment_details" d SET "purchase_order_id" = d."source_record_id"
WHERE d."source_module" = 'PO' AND EXISTS (SELECT 1 FROM "purchase_order" po WHERE po."id" = d."source_record_id" AND po."company_id" = d."company_id");
UPDATE "request_for_payment_details" d SET "purchase_order_entry_id" = d."source_detail_id"
WHERE d."source_module" = 'PO' AND EXISTS (SELECT 1 FROM "purchase_order_entries" e WHERE e."id" = d."source_detail_id" AND e."company_id" = d."company_id");
UPDATE "request_for_payment_details" d SET "accounts_payable_voucher_id" = d."source_record_id"
WHERE d."source_module" = 'APV' AND EXISTS (SELECT 1 FROM "accounts_payable_vouchers" a WHERE a."apv_id" = d."source_record_id" AND a."company_id" = d."company_id");
UPDATE "request_for_payment_details" d SET "accounts_payable_voucher_detail_id" = d."source_detail_id"
WHERE d."source_module" = 'APV' AND EXISTS (SELECT 1 FROM "accounts_payable_voucher_details" a WHERE a."id" = d."source_detail_id" AND a."company_id" = d."company_id");

-- Backfill: PCF/RF Count Sheet vouchers store the source id in pcv_id for both PCV and RF.
UPDATE "pcf_rf_count_sheet_vouchers" v SET "petty_cash_voucher_id" = v."pcv_id"
WHERE v."source_module" = 'PCV' AND EXISTS (SELECT 1 FROM "petty_cash_vouchers" p WHERE p."id" = v."pcv_id");
UPDATE "pcf_rf_count_sheet_vouchers" v SET "revolving_fund_id" = v."pcv_id"
WHERE v."source_module" = 'RF' AND EXISTS (SELECT 1 FROM "revolving_funds" r WHERE r."id" = v."pcv_id");

-- Backfill: APV and ATS copied from a Purchase Order by number.
UPDATE "accounts_payable_vouchers" a SET "purchase_order_id" = m."id"
FROM (SELECT "company_id", "trans_no", MIN("id") AS "id" FROM "purchase_order" GROUP BY "company_id", "trans_no" HAVING COUNT(*) = 1) m
WHERE a."purchase_order_id" IS NULL AND m."company_id" = a."company_id" AND m."trans_no" = TRIM(a."reference_no");
UPDATE "advances_to_suppliers" a SET "purchase_order_id" = m."id"
FROM (SELECT "company_id", "trans_no", MIN("id") AS "id" FROM "purchase_order" GROUP BY "company_id", "trans_no" HAVING COUNT(*) = 1) m
WHERE a."purchase_order_id" IS NULL AND m."company_id" = a."company_id" AND m."trans_no" = TRIM(a."po_reference");

-- Backfill: Journal Voucher lines copied from a Cash or Disbursement Voucher by number.
UPDATE "journal_voucher_details" d SET "cash_voucher_id" = m."id"
FROM (SELECT "company_id", "transaction_no", MIN("id") AS "id" FROM "cash_vouchers" GROUP BY "company_id", "transaction_no" HAVING COUNT(*) = 1) m
WHERE d."source" = 'CV' AND m."company_id" = d."company_id" AND m."transaction_no" = TRIM(d."voucher_no");
UPDATE "journal_voucher_details" d SET "disbursement_voucher_id" = m."id"
FROM (SELECT "company_id", "transaction_no", MIN("id") AS "id" FROM "disbursement_vouchers" GROUP BY "company_id", "transaction_no" HAVING COUNT(*) = 1) m
WHERE d."source" = 'DV' AND m."company_id" = d."company_id" AND m."transaction_no" = TRIM(d."voucher_no");

-- Backfill: cash_vouchers header source by reference module and number.
UPDATE "cash_vouchers" v SET "accounts_payable_voucher_id" = m."id"
FROM (SELECT "company_id", "transaction_no", MIN("apv_id") AS "id" FROM "accounts_payable_vouchers" GROUP BY "company_id", "transaction_no" HAVING COUNT(*) = 1) m
WHERE v."reference_module" = 'Accounts Payable Voucher' AND m."company_id" = v."company_id" AND m."transaction_no" IN (TRIM(v."voucher_reference_no_snapshot"), TRIM(v."reference_no_snapshot"));
UPDATE "cash_vouchers" v SET "advances_to_supplier_id" = m."id"
FROM (SELECT "company_id", "transaction_no", MIN("id") AS "id" FROM "advances_to_suppliers" GROUP BY "company_id", "transaction_no" HAVING COUNT(*) = 1) m
WHERE v."reference_module" = 'Advances to Suppliers' AND m."company_id" = v."company_id" AND m."transaction_no" IN (TRIM(v."voucher_reference_no_snapshot"), TRIM(v."reference_no_snapshot"));
UPDATE "cash_vouchers" v SET "cash_advance_id" = m."id"
FROM (SELECT "company_id", "transaction_no", MIN("id") AS "id" FROM "cash_advances" GROUP BY "company_id", "transaction_no" HAVING COUNT(*) = 1) m
WHERE v."reference_module" IN ('Employee Advance', 'Cash Advance Reimbursement') AND m."company_id" = v."company_id" AND m."transaction_no" IN (TRIM(v."voucher_reference_no_snapshot"), TRIM(v."reference_no_snapshot"));
UPDATE "cash_vouchers" v SET "petty_cash_replenishment_id" = m."id"
FROM (SELECT "company_id", "transaction_no", MIN("id") AS "id" FROM "petty_cash_replenishments" GROUP BY "company_id", "transaction_no" HAVING COUNT(*) = 1) m
WHERE v."reference_module" = 'Petty Cash Replenishment' AND m."company_id" = v."company_id" AND m."transaction_no" IN (TRIM(v."voucher_reference_no_snapshot"), TRIM(v."reference_no_snapshot"));
UPDATE "cash_vouchers" v SET "revolving_fund_replenishment_id" = m."id"
FROM (SELECT "company_id", "transaction_no", MIN("id") AS "id" FROM "revolving_fund_replenishments" GROUP BY "company_id", "transaction_no" HAVING COUNT(*) = 1) m
WHERE v."reference_module" = 'Revolving Fund Replenishment' AND m."company_id" = v."company_id" AND m."transaction_no" IN (TRIM(v."voucher_reference_no_snapshot"), TRIM(v."reference_no_snapshot"));

-- Backfill: disbursement_vouchers header source by reference module and number.
UPDATE "disbursement_vouchers" v SET "accounts_payable_voucher_id" = m."id"
FROM (SELECT "company_id", "transaction_no", MIN("apv_id") AS "id" FROM "accounts_payable_vouchers" GROUP BY "company_id", "transaction_no" HAVING COUNT(*) = 1) m
WHERE v."reference_module" = 'Accounts Payable Voucher' AND m."company_id" = v."company_id" AND m."transaction_no" IN (TRIM(v."voucher_reference_no_snapshot"), TRIM(v."reference_no_snapshot"));
UPDATE "disbursement_vouchers" v SET "advances_to_supplier_id" = m."id"
FROM (SELECT "company_id", "transaction_no", MIN("id") AS "id" FROM "advances_to_suppliers" GROUP BY "company_id", "transaction_no" HAVING COUNT(*) = 1) m
WHERE v."reference_module" = 'Advances to Suppliers' AND m."company_id" = v."company_id" AND m."transaction_no" IN (TRIM(v."voucher_reference_no_snapshot"), TRIM(v."reference_no_snapshot"));
UPDATE "disbursement_vouchers" v SET "cash_advance_id" = m."id"
FROM (SELECT "company_id", "transaction_no", MIN("id") AS "id" FROM "cash_advances" GROUP BY "company_id", "transaction_no" HAVING COUNT(*) = 1) m
WHERE v."reference_module" IN ('Employee Advance', 'Cash Advance Reimbursement') AND m."company_id" = v."company_id" AND m."transaction_no" IN (TRIM(v."voucher_reference_no_snapshot"), TRIM(v."reference_no_snapshot"));
UPDATE "disbursement_vouchers" v SET "petty_cash_replenishment_id" = m."id"
FROM (SELECT "company_id", "transaction_no", MIN("id") AS "id" FROM "petty_cash_replenishments" GROUP BY "company_id", "transaction_no" HAVING COUNT(*) = 1) m
WHERE v."reference_module" = 'Petty Cash Replenishment' AND m."company_id" = v."company_id" AND m."transaction_no" IN (TRIM(v."voucher_reference_no_snapshot"), TRIM(v."reference_no_snapshot"));
UPDATE "disbursement_vouchers" v SET "revolving_fund_replenishment_id" = m."id"
FROM (SELECT "company_id", "transaction_no", MIN("id") AS "id" FROM "revolving_fund_replenishments" GROUP BY "company_id", "transaction_no" HAVING COUNT(*) = 1) m
WHERE v."reference_module" = 'Revolving Fund Replenishment' AND m."company_id" = v."company_id" AND m."transaction_no" IN (TRIM(v."voucher_reference_no_snapshot"), TRIM(v."reference_no_snapshot"));

-- Backfill: official_receipts copied from a Service Invoice by number.
UPDATE "official_receipts" r SET "service_invoice_id" = m."id"
FROM (SELECT "company_id", "transaction_no", MIN("id") AS "id" FROM "service_invoices" GROUP BY "company_id", "transaction_no" HAVING COUNT(*) = 1) m
WHERE m."company_id" = r."company_id" AND m."transaction_no" = TRIM(r."reference_no");

-- Backfill: acknowledgement_receipts copied from a Service Invoice by number.
UPDATE "acknowledgement_receipts" r SET "service_invoice_id" = m."id"
FROM (SELECT "company_id", "transaction_no", MIN("id") AS "id" FROM "service_invoices" GROUP BY "company_id", "transaction_no" HAVING COUNT(*) = 1) m
WHERE m."company_id" = r."company_id" AND m."transaction_no" = TRIM(r."reference_no");

-- Backfill: provisional_receipts copied from a Service Invoice by number.
UPDATE "provisional_receipts" r SET "service_invoice_id" = m."id"
FROM (SELECT "company_id", "transaction_no", MIN("id") AS "id" FROM "service_invoices" GROUP BY "company_id", "transaction_no" HAVING COUNT(*) = 1) m
WHERE m."company_id" = r."company_id" AND m."transaction_no" = TRIM(r."reference_no");
