BEGIN;

-- Preserve each employee's existing posting account while changing the party
-- relationship from a Chart Account to a Disbursement Type (DefaultAccount).
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "parties" p
    JOIN "chart_accounts" a ON a."id" = p."employee_payable_account_id"
    WHERE a."company_id" <> p."company_id"
       OR a."account_type" IS DISTINCT FROM 'LIABILITY'::"ChartAccountType"
       OR NOT a."is_posting_account"
  ) THEN
    RAISE EXCEPTION 'Employee payable mappings must reference posting liability accounts in the same company before migration.';
  END IF;
END $$;

ALTER TABLE "parties" ADD COLUMN "employee_payable_disbursement_type_id" BIGINT;

-- Reuse existing types. Create a type only for legacy accounts without one;
-- include the account ID in the name to keep custom account mappings distinct.
INSERT INTO "default_accounts" (
  "company_id", "type", "name", "description", "status", "account_setup_mode", "expense_coa_id"
)
SELECT DISTINCT a."company_id", 'EXPENSE'::"DefaultAccountTemplateType",
  'Employee Payable - ' || a."account_code" || ' (' || a."id" || ')',
  'Migrated employee payable mapping: ' || LEFT(a."account_title", 400),
  a."status", 'EXISTING'::"ServiceAccountSetupMode", a."id"
FROM "parties" p
JOIN "chart_accounts" a ON a."id" = p."employee_payable_account_id"
WHERE NOT EXISTS (
  SELECT 1 FROM "default_accounts" d
  WHERE d."company_id" = p."company_id"
    AND d."type" = 'EXPENSE'
    AND d."expense_coa_id" = a."id"
    AND d."deleted_at" IS NULL
);

UPDATE "parties" p
SET "employee_payable_disbursement_type_id" = (
  SELECT d."id" FROM "default_accounts" d
  WHERE d."company_id" = p."company_id"
    AND d."type" = 'EXPENSE'
    AND d."expense_coa_id" = p."employee_payable_account_id"
    AND d."deleted_at" IS NULL
  ORDER BY (d."status" = 'ACTIVE') DESC,
    (d."name" = 'Employee Reimbursement Payable') DESC, d."id"
  LIMIT 1
)
WHERE p."employee_payable_account_id" IS NOT NULL;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "parties"
    WHERE "employee_payable_account_id" IS NOT NULL
      AND "employee_payable_disbursement_type_id" IS NULL
  ) THEN
    RAISE EXCEPTION 'An existing employee payable mapping could not be converted to a Disbursement Type.';
  END IF;
END $$;

ALTER TABLE "parties" ADD CONSTRAINT "parties_employee_payable_disbursement_type_id_fkey"
  FOREIGN KEY ("employee_payable_disbursement_type_id") REFERENCES "default_accounts"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "parties_employee_payable_disbursement_type_id_idx"
  ON "parties"("employee_payable_disbursement_type_id");

ALTER TABLE "parties" DROP CONSTRAINT "parties_employee_payable_account_id_fkey";
DROP INDEX "parties_employee_payable_account_id_idx";
ALTER TABLE "parties" DROP COLUMN "employee_payable_account_id";

COMMIT;
