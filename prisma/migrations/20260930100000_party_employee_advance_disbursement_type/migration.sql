INSERT INTO "default_accounts" ("company_id", "type", "name", "description", "status", "expense_coa_id", "created_at")
SELECT ca."company_id", 'EXPENSE'::"DefaultAccountTemplateType", template."name", template."name", ca."status", ca."id", NOW()
FROM (VALUES ('Advances To Employees', '1010103004'), ('Advances To Suppliers', '1010103003')) AS template("name", "account_code")
JOIN "chart_accounts" ca ON ca."account_code" = template."account_code"
WHERE ca."deleted_at" IS NULL
ON CONFLICT ("company_id", "type", "name") DO NOTHING;

ALTER TABLE "parties" ADD COLUMN "employee_advance_disbursement_type_id" BIGINT;

UPDATE "parties" p
SET "employee_advance_disbursement_type_id" = da."id"
FROM "default_accounts" da
WHERE da."company_id" = p."company_id"
  AND da."type" = 'EXPENSE'
  AND da."expense_coa_id" = p."employee_advance_account_id"
  AND da."deleted_at" IS NULL
  AND da."id" = (
    SELECT candidate."id"
    FROM "default_accounts" candidate
    WHERE candidate."company_id" = p."company_id"
      AND candidate."type" = 'EXPENSE'
      AND candidate."expense_coa_id" = p."employee_advance_account_id"
      AND candidate."deleted_at" IS NULL
    ORDER BY (candidate."name" = 'Advances To Employees') DESC, candidate."id"
    LIMIT 1
  );

UPDATE "parties" p
SET "employee_advance_disbursement_type_id" = da."id"
FROM "default_accounts" da
WHERE p."employee_advance_disbursement_type_id" IS NULL
  AND 'EMPLOYEE' = ANY(p."party_types")
  AND da."company_id" = p."company_id"
  AND da."type" = 'EXPENSE'
  AND da."name" = 'Advances To Employees'
  AND da."deleted_at" IS NULL;

CREATE INDEX "parties_employee_advance_disbursement_type_id_idx" ON "parties"("employee_advance_disbursement_type_id");
ALTER TABLE "parties" ADD CONSTRAINT "parties_employee_advance_disbursement_type_id_fkey"
  FOREIGN KEY ("employee_advance_disbursement_type_id") REFERENCES "default_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
