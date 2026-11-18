ALTER TABLE "cash_advance_types" ADD COLUMN "code" VARCHAR(120);

WITH numbered AS (
  SELECT "id", 'CATM' || LPAD(ROW_NUMBER() OVER (PARTITION BY "company_id" ORDER BY "created_at", "id")::text, 6, '0') AS generated_code
  FROM "cash_advance_types"
)
UPDATE "cash_advance_types" AS type
SET "code" = numbered.generated_code
FROM numbered
WHERE type."id" = numbered."id";

ALTER TABLE "cash_advance_types" ALTER COLUMN "code" SET NOT NULL;
CREATE UNIQUE INDEX "cash_advance_types_company_id_code_key" ON "cash_advance_types"("company_id", "code");
