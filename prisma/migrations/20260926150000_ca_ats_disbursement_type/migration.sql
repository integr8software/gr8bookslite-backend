-- Align CashAdvance and AdvanceToSupplier with Petty Cash disbursement type structure
BEGIN;

-- 1. Cash Advances
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'cash_advances' AND column_name = 'credit_account_id'
  ) THEN
    IF EXISTS (
      SELECT 1 FROM pg_constraint WHERE conname = 'cash_advances_credit_account_id_fkey'
    ) THEN
      ALTER TABLE "cash_advances" DROP CONSTRAINT "cash_advances_credit_account_id_fkey";
    END IF;
    ALTER TABLE "cash_advances" RENAME COLUMN "credit_account_id" TO "expense_account_id";
  END IF;
END $$;

ALTER TABLE "cash_advances"
  ADD COLUMN IF NOT EXISTS "expense_type_id" BIGINT,
  ADD COLUMN IF NOT EXISTS "expense_type_snapshot" VARCHAR(250);

UPDATE "cash_advances" AS ca
SET "expense_type_id" = da."id", "expense_type_snapshot" = da."name"
FROM "default_accounts" AS da
WHERE ca."company_id" = da."company_id"
  AND ca."expense_account_id" = da."expense_coa_id"
  AND da."type" = 'EXPENSE'
  AND da."deleted_at" IS NULL
  AND ca."expense_type_id" IS NULL;

CREATE INDEX IF NOT EXISTS "cash_advances_expense_type_id_idx" ON "cash_advances"("expense_type_id");
CREATE INDEX IF NOT EXISTS "cash_advances_expense_account_id_idx" ON "cash_advances"("expense_account_id");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'cash_advances_expense_type_id_fkey'
  ) THEN
    ALTER TABLE "cash_advances" ADD CONSTRAINT "cash_advances_expense_type_id_fkey"
      FOREIGN KEY ("expense_type_id") REFERENCES "default_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'cash_advances_expense_account_id_fkey'
  ) THEN
    ALTER TABLE "cash_advances" ADD CONSTRAINT "cash_advances_expense_account_id_fkey"
      FOREIGN KEY ("expense_account_id") REFERENCES "chart_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- 2. Advances to Suppliers
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'advances_to_suppliers' AND column_name = 'credit_account_id'
  ) THEN
    IF EXISTS (
      SELECT 1 FROM pg_constraint WHERE conname = 'advances_to_suppliers_credit_account_id_fkey'
    ) THEN
      ALTER TABLE "advances_to_suppliers" DROP CONSTRAINT "advances_to_suppliers_credit_account_id_fkey";
    END IF;
    ALTER TABLE "advances_to_suppliers" RENAME COLUMN "credit_account_id" TO "expense_account_id";
  END IF;
END $$;

ALTER TABLE "advances_to_suppliers"
  ADD COLUMN IF NOT EXISTS "expense_type_id" BIGINT,
  ADD COLUMN IF NOT EXISTS "expense_type_snapshot" VARCHAR(250);

UPDATE "advances_to_suppliers" AS ats
SET "expense_type_id" = da."id", "expense_type_snapshot" = da."name"
FROM "default_accounts" AS da
WHERE ats."company_id" = da."company_id"
  AND ats."expense_account_id" = da."expense_coa_id"
  AND da."type" = 'EXPENSE'
  AND da."deleted_at" IS NULL
  AND ats."expense_type_id" IS NULL;

CREATE INDEX IF NOT EXISTS "advances_to_suppliers_expense_type_id_idx" ON "advances_to_suppliers"("expense_type_id");
CREATE INDEX IF NOT EXISTS "advances_to_suppliers_expense_account_id_idx" ON "advances_to_suppliers"("expense_account_id");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'advances_to_suppliers_expense_type_id_fkey'
  ) THEN
    ALTER TABLE "advances_to_suppliers" ADD CONSTRAINT "advances_to_suppliers_expense_type_id_fkey"
      FOREIGN KEY ("expense_type_id") REFERENCES "default_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'advances_to_suppliers_expense_account_id_fkey'
  ) THEN
    ALTER TABLE "advances_to_suppliers" ADD CONSTRAINT "advances_to_suppliers_expense_account_id_fkey"
      FOREIGN KEY ("expense_account_id") REFERENCES "chart_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

COMMIT;
