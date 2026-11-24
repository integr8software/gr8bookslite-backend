-- Cash Advance Type maps directly to its Employee Advance account (no Disbursement Type).
ALTER TABLE "cash_advance_types" ADD COLUMN "advance_account_id" BIGINT;

-- Backfill from the previously selected Disbursement Type's expense account.
UPDATE "cash_advance_types" t
   SET "advance_account_id" = d."expense_coa_id"
  FROM "default_accounts" d
 WHERE d."id" = t."advance_disbursement_type_id"
   AND d."company_id" = t."company_id";

ALTER TABLE "cash_advance_types" DROP CONSTRAINT IF EXISTS "cash_advance_types_advance_disbursement_type_id_fkey";
DROP INDEX IF EXISTS "cash_advance_types_advance_disbursement_type_id_idx";
ALTER TABLE "cash_advance_types" DROP COLUMN "advance_disbursement_type_id";

ALTER TABLE "cash_advance_types" ADD CONSTRAINT "cash_advance_types_advance_account_id_fkey"
  FOREIGN KEY ("advance_account_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "cash_advance_types_advance_account_id_idx" ON "cash_advance_types"("advance_account_id");

-- Receipt detail lines keep their own account (for lines copied with an explicit account, e.g. Cash Advance refunds).
ALTER TABLE "official_receipt_details"
  ADD COLUMN "account_id" BIGINT,
  ADD COLUMN "account_code_snapshot" VARCHAR(80),
  ADD COLUMN "account_title_snapshot" VARCHAR(255);
ALTER TABLE "official_receipt_details" ADD CONSTRAINT "official_receipt_details_account_id_fkey"
  FOREIGN KEY ("account_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "official_receipt_details_account_id_idx" ON "official_receipt_details"("account_id");

ALTER TABLE "collection_receipt_details"
  ADD COLUMN "account_id" BIGINT,
  ADD COLUMN "account_code_snapshot" VARCHAR(80),
  ADD COLUMN "account_title_snapshot" VARCHAR(255);
ALTER TABLE "collection_receipt_details" ADD CONSTRAINT "collection_receipt_details_account_id_fkey"
  FOREIGN KEY ("account_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "collection_receipt_details_account_id_idx" ON "collection_receipt_details"("account_id");

ALTER TABLE "acknowledgement_receipt_details"
  ADD COLUMN "account_id" BIGINT,
  ADD COLUMN "account_code_snapshot" VARCHAR(80),
  ADD COLUMN "account_title_snapshot" VARCHAR(255);
ALTER TABLE "acknowledgement_receipt_details" ADD CONSTRAINT "acknowledgement_receipt_details_account_id_fkey"
  FOREIGN KEY ("account_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "acknowledgement_receipt_details_account_id_idx" ON "acknowledgement_receipt_details"("account_id");
