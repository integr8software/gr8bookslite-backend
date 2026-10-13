ALTER TABLE "collection_receipts"
ADD COLUMN IF NOT EXISTS "temporary_id" VARCHAR(100);

CREATE INDEX IF NOT EXISTS "collection_receipts_company_temporary_id_idx"
ON "collection_receipts"("company_id", "temporary_id");
