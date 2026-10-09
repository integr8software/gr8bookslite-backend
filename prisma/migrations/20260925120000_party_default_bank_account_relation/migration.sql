ALTER TABLE "parties"
ADD COLUMN "default_bank_account_id" BIGINT;

-- Only migrate legacy bank defaults when they identify exactly one account in
-- the same company. Abort instead of silently discarding ambiguous/unmatched
-- bank details during the column cleanup below.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "parties" p
    WHERE (
      NULLIF(BTRIM(p."default_bank"), '') IS NOT NULL
      OR NULLIF(BTRIM(p."default_bank_account_no"), '') IS NOT NULL
    )
    AND (
      SELECT COUNT(*)
      FROM "bank_accounts" b
      WHERE b."company_id" = p."company_id"
        AND LOWER(BTRIM(b."bank_name")) = LOWER(BTRIM(p."default_bank"))
        AND (
          NULLIF(BTRIM(p."default_bank_account_no"), '') IS NULL
          OR BTRIM(b."account_number") = BTRIM(p."default_bank_account_no")
        )
    ) <> 1
  ) THEN
    RAISE EXCEPTION 'Party default bank values must match exactly one bank_accounts row in the same company. Resolve legacy values before applying this migration.';
  END IF;
END $$;

UPDATE "parties" p
SET "default_bank_account_id" = b."id"
FROM "bank_accounts" b
WHERE b."company_id" = p."company_id"
  AND LOWER(BTRIM(b."bank_name")) = LOWER(BTRIM(p."default_bank"))
  AND (
    NULLIF(BTRIM(p."default_bank_account_no"), '') IS NULL
    OR BTRIM(b."account_number") = BTRIM(p."default_bank_account_no")
  )
  AND (
    NULLIF(BTRIM(p."default_bank"), '') IS NOT NULL
    OR NULLIF(BTRIM(p."default_bank_account_no"), '') IS NOT NULL
  );

ALTER TABLE "parties"
ADD CONSTRAINT "parties_default_bank_account_id_fkey"
FOREIGN KEY ("default_bank_account_id") REFERENCES "bank_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "parties_default_bank_account_id_idx" ON "parties"("default_bank_account_id");

ALTER TABLE "parties"
DROP COLUMN "default_bank",
DROP COLUMN "default_bank_account_no";
