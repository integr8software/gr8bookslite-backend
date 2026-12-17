-- Credit & Debit Types: standard table shape, Chart of Accounts FK, and memo FKs (decision 2026-12-14).

-- 1. Rename table, sequence and constraints.
ALTER TABLE "credit_debit_maintenance" RENAME TO "credit_debit_types";
ALTER SEQUENCE "credit_debit_maintenance_id_seq" RENAME TO "credit_debit_types_id_seq";
ALTER TABLE "credit_debit_types" RENAME CONSTRAINT "credit_debit_maintenance_pkey" TO "credit_debit_types_pkey";
ALTER INDEX "credit_debit_maintenance_company_id_status_idx" RENAME TO "credit_debit_types_company_status_idx";
ALTER INDEX "credit_debit_maintenance_company_kind_name_key" RENAME TO "credit_debit_types_company_kind_name_key";
ALTER INDEX "credit_debit_maintenance_company_seed_key" RENAME TO "credit_debit_types_company_seed_key";

-- 2. Standard column names and sizes.
ALTER TABLE "credit_debit_types" RENAME COLUMN "memo_type" TO "name";
ALTER TABLE "credit_debit_types" RENAME COLUMN "purpose" TO "description";
ALTER TABLE "credit_debit_types" ALTER COLUMN "name" TYPE VARCHAR(250);
ALTER TABLE "credit_debit_types" ALTER COLUMN "normalized_name" TYPE VARCHAR(250);

-- 3. Uppercase enums; status uses the shared ChartAccountStatus.
ALTER TYPE "CreditDebitMemoKind" RENAME VALUE 'Credit' TO 'CREDIT';
ALTER TYPE "CreditDebitMemoKind" RENAME VALUE 'Debit' TO 'DEBIT';
ALTER TABLE "credit_debit_types" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "credit_debit_types" ALTER COLUMN "status" TYPE "ChartAccountStatus"
  USING (CASE WHEN "status"::text = 'Active' THEN 'ACTIVE' ELSE 'INACTIVE' END)::"ChartAccountStatus";
ALTER TABLE "credit_debit_types" ALTER COLUMN "status" SET DEFAULT 'ACTIVE';
DROP TYPE "CreditDebitMemoStatus";

-- 4. Default account becomes a Chart of Accounts FK.
ALTER TABLE "credit_debit_types" ADD COLUMN "default_coa_id" BIGINT;
-- Seeded types: the standard account code from credit-debit-types.seed.ts.
UPDATE "credit_debit_types" t
SET "default_coa_id" = a."id"
FROM (VALUES
  ('credit-sales-return', '4010000004'), ('credit-sales-discount', '4010001002'), ('credit-price-adjustment', '4010000004'),
  ('credit-overbilling', '4010000004'), ('credit-damaged', '4010000004'), ('credit-short-shipment', '4010000004'),
  ('credit-service', '4020000001'), ('credit-other', '4010000004'), ('debit-additional', '4010000001'),
  ('debit-price-adjustment', '4010000001'), ('debit-underbilling', '4010000001'), ('debit-freight', '4010000003'),
  ('debit-handling', '4010000003'), ('debit-service', '4020000001'), ('debit-late-payment', '4010000003'),
  ('debit-finance', '4010000003'), ('debit-bank', '4010000003'), ('debit-miscellaneous', '4010000003'),
  ('debit-tax', '2010002005'), ('debit-ewt', '1010104008')
) AS s("seed_key", "account_code")
JOIN "chart_accounts" a ON a."account_code" = s."account_code" AND a."is_posting_account" = true AND a."status" = 'ACTIVE' AND a."deleted_at" IS NULL
WHERE t."seed_key" = s."seed_key" AND a."company_id" = t."company_id";
-- Other types: an account whose title equals the old text, within the company.
UPDATE "credit_debit_types" t
SET "default_coa_id" = (
  SELECT a."id" FROM "chart_accounts" a
  WHERE a."company_id" = t."company_id"
    AND a."is_posting_account" = true
    AND a."status" = 'ACTIVE'
    AND a."deleted_at" IS NULL
    AND lower(a."account_title") = lower(trim(t."default_account"))
  ORDER BY a."id"
  LIMIT 1
)
WHERE t."default_coa_id" IS NULL;
-- A type without an account cannot be picked on a memo.
UPDATE "credit_debit_types" SET "status" = 'INACTIVE' WHERE "default_coa_id" IS NULL;
ALTER TABLE "credit_debit_types" DROP COLUMN "default_account";
CREATE INDEX "credit_debit_types_default_coa_id_idx" ON "credit_debit_types"("default_coa_id");
ALTER TABLE "credit_debit_types" ADD CONSTRAINT "credit_debit_types_default_coa_id_fkey"
  FOREIGN KEY ("default_coa_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 5. Memos reference their type; the text column stays as the name snapshot.
-- Memo types typed on memos that have no matching type become inactive types, so every memo keeps a valid FK.
INSERT INTO "credit_debit_types" ("company_id", "memo_kind", "name", "normalized_name", "description", "status", "updated_at")
SELECT DISTINCT ON (m."company_id", lower(trim(m."credit_memo_type")))
  m."company_id", 'CREDIT', trim(m."credit_memo_type"), lower(trim(m."credit_memo_type")), trim(m."credit_memo_type"), 'INACTIVE', CURRENT_TIMESTAMP
FROM "credit_memos" m
ON CONFLICT ("company_id", "memo_kind", "normalized_name") DO NOTHING;

INSERT INTO "credit_debit_types" ("company_id", "memo_kind", "name", "normalized_name", "description", "status", "updated_at")
SELECT DISTINCT ON (m."company_id", lower(trim(m."debit_memo_type")))
  m."company_id", 'DEBIT', trim(m."debit_memo_type"), lower(trim(m."debit_memo_type")), trim(m."debit_memo_type"), 'INACTIVE', CURRENT_TIMESTAMP
FROM "debit_memos" m
ON CONFLICT ("company_id", "memo_kind", "normalized_name") DO NOTHING;

ALTER TABLE "credit_memos" ADD COLUMN "credit_debit_type_id" BIGINT;
UPDATE "credit_memos" m SET "credit_debit_type_id" = t."id"
FROM "credit_debit_types" t
WHERE t."company_id" = m."company_id" AND t."memo_kind" = 'CREDIT' AND t."normalized_name" = lower(trim(m."credit_memo_type"));
ALTER TABLE "credit_memos" ALTER COLUMN "credit_debit_type_id" SET NOT NULL;
CREATE INDEX "credit_memos_credit_debit_type_id_idx" ON "credit_memos"("credit_debit_type_id");
ALTER TABLE "credit_memos" ADD CONSTRAINT "credit_memos_credit_debit_type_id_fkey"
  FOREIGN KEY ("credit_debit_type_id") REFERENCES "credit_debit_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "debit_memos" ADD COLUMN "credit_debit_type_id" BIGINT;
UPDATE "debit_memos" m SET "credit_debit_type_id" = t."id"
FROM "credit_debit_types" t
WHERE t."company_id" = m."company_id" AND t."memo_kind" = 'DEBIT' AND t."normalized_name" = lower(trim(m."debit_memo_type"));
ALTER TABLE "debit_memos" ALTER COLUMN "credit_debit_type_id" SET NOT NULL;
CREATE INDEX "debit_memos_credit_debit_type_id_idx" ON "debit_memos"("credit_debit_type_id");
ALTER TABLE "debit_memos" ADD CONSTRAINT "debit_memos_credit_debit_type_id_fkey"
  FOREIGN KEY ("credit_debit_type_id") REFERENCES "credit_debit_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
