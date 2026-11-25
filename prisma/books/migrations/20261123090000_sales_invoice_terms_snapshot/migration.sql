-- AlterTable
ALTER TABLE "sales_invoices" ADD COLUMN "terms_snapshot" VARCHAR(150);

-- Backfill the payment terms name from the saved form values.
UPDATE "sales_invoices"
SET "terms_snapshot" = LEFT(NULLIF(TRIM("form_values"->>'terms'), ''), 150)
WHERE "terms_snapshot" IS NULL;
