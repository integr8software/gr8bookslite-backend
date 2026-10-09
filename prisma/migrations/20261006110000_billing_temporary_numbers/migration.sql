ALTER TABLE "billings"
ADD COLUMN IF NOT EXISTS "temporary_id" VARCHAR(100);

CREATE INDEX IF NOT EXISTS "billings_company_temporary_id_idx"
ON "billings"("company_id", "temporary_id");
