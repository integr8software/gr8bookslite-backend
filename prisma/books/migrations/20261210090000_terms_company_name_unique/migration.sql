-- Payment Terms: a term name is unique within each company (user decision 2026-12-10).
-- The service also rejects names that differ only by case or surrounding spaces.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "terms"
    GROUP BY "company_id", "name"
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate term names exist within a company. Rename them before applying terms_company_name_key.';
  END IF;
END $$;

CREATE UNIQUE INDEX "terms_company_name_key" ON "terms"("company_id", "name");
