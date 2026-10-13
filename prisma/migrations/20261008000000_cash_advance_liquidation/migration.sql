-- Existing CA rows remain requests. No historical voucher is inferred to be paid.
ALTER TABLE "cash_advances" ADD COLUMN "cancelled_release_amount" DECIMAL(18,2) NOT NULL DEFAULT 0;
ALTER TABLE "cash_advances" ADD COLUMN "liquidation_due_date" DATE;
ALTER TABLE "cash_advances" ADD COLUMN "returned_for_correction_at" TIMESTAMP(3);
CREATE TYPE "CashAdvanceLiquidationStatus" AS ENUM ('DRAFT','FOR_REVIEW','FOR_APPROVAL','RETURNED_FOR_CORRECTION','APPROVED','POSTED','REJECTED','REVERSED');
CREATE TYPE "CashAdvanceSettlementDocumentPurpose" AS ENUM ('ADVANCE_RELEASE','REIMBURSEMENT','REFUND');
CREATE TABLE "cash_advance_liquidation_batches" (
  "id" BIGSERIAL PRIMARY KEY,
  "cash_advance_id" BIGINT NOT NULL,
  "company_id" INTEGER NOT NULL,
  "branch_unit_id" INTEGER NOT NULL,
  "status" "CashAdvanceLiquidationStatus" NOT NULL DEFAULT 'DRAFT',
  "is_final" BOOLEAN NOT NULL DEFAULT false,
  "payable_account_id" BIGINT,
  "remarks" VARCHAR(500),
  "created_by_user_id" INTEGER,
  "approved_by_user_id" INTEGER,
  "posted_by_user_id" INTEGER,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "posted_at" TIMESTAMP(3)
);
CREATE INDEX "cash_advance_liquidation_batches_cash_advance_id_status_idx" ON "cash_advance_liquidation_batches"("cash_advance_id","status");
CREATE TABLE "cash_advance_liquidation_lines" (
  "id" BIGSERIAL PRIMARY KEY,
  "batch_id" BIGINT NOT NULL,
  "line_number" INTEGER NOT NULL,
  "account_id" BIGINT NOT NULL,
  "amount" DECIMAL(18,2) NOT NULL,
  "entry_side" VARCHAR(6) NOT NULL DEFAULT 'DEBIT',
  "particulars" VARCHAR(500),
  "evidence_ref" VARCHAR(255),
  CONSTRAINT "cash_advance_liquidation_lines_batch_id_line_number_key" UNIQUE ("batch_id","line_number")
);
CREATE TABLE "cash_advance_settlement_documents" (
  "id" BIGSERIAL PRIMARY KEY,
  "cash_advance_id" BIGINT NOT NULL,
  "company_id" INTEGER NOT NULL,
  "document_type" VARCHAR(2) NOT NULL,
  "document_id" BIGINT NOT NULL,
  "purpose" "CashAdvanceSettlementDocumentPurpose" NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "cash_advance_settlement_documents_document_type_document_id_key" UNIQUE ("document_type","document_id")
);
CREATE INDEX "cash_advance_settlement_documents_cash_advance_id_purpose_idx" ON "cash_advance_settlement_documents"("cash_advance_id","purpose");
ALTER TABLE "cash_advance_liquidation_batches" ADD CONSTRAINT "cash_advance_liquidation_batches_cash_advance_id_fkey"
  FOREIGN KEY ("cash_advance_id") REFERENCES "cash_advances"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cash_advance_liquidation_lines" ADD CONSTRAINT "cash_advance_liquidation_lines_batch_id_fkey"
  FOREIGN KEY ("batch_id") REFERENCES "cash_advance_liquidation_batches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cash_advance_settlement_documents" ADD CONSTRAINT "cash_advance_settlement_documents_cash_advance_id_fkey"
  FOREIGN KEY ("cash_advance_id") REFERENCES "cash_advances"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- Align existing AR journals with posted AR source status; this does not classify any AR as a CA refund.
UPDATE "journal_entry_header" AS j
SET "status" = 'Posted'
FROM "acknowledgement_receipts" AS ar
WHERE j."company_id" = ar."company_id"
  AND j."reference_type" = 'AR'
  AND j."reference_id" = ar."id"
  AND ar."status" = 'POSTED'
  AND j."status" <> 'Posted';
