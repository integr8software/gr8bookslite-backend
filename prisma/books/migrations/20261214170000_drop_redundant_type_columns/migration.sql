-- Drop columns that no user flow needs (decision 2026-12-14).

-- 1. Credit & Debit Types: name uniqueness ignoring case is checked by the service; the seed matches defaults by kind + name.
DROP INDEX "credit_debit_types_company_seed_key";
DROP INDEX "credit_debit_types_company_kind_name_key";
ALTER TABLE "credit_debit_types" DROP COLUMN "seed_key";
ALTER TABLE "credit_debit_types" DROP COLUMN "normalized_name";
CREATE UNIQUE INDEX "credit_debit_types_company_kind_name_key" ON "credit_debit_types"("company_id", "memo_kind", "name");

-- 2. Disbursement and Collection Types: nothing soft-deletes them, and every save writes account_setup_mode EXISTING.
-- A row soft-deleted in the old default_accounts table stays hidden from pickers as INACTIVE.
UPDATE "disbursement_types" SET "status" = 'INACTIVE' WHERE "deleted_at" IS NOT NULL;
UPDATE "collection_types" SET "status" = 'INACTIVE' WHERE "deleted_at" IS NOT NULL;
ALTER TABLE "disbursement_types" DROP COLUMN "deleted_at";
ALTER TABLE "disbursement_types" DROP COLUMN "account_setup_mode";
ALTER TABLE "collection_types" DROP COLUMN "deleted_at";
ALTER TABLE "collection_types" DROP COLUMN "account_setup_mode";
