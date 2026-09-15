CREATE TYPE "CreditDebitMemoKind" AS ENUM ('Credit', 'Debit');
CREATE TYPE "CreditDebitMemoStatus" AS ENUM ('Active', 'Inactive');
CREATE TABLE "credit_debit_maintenance" (
 "id" BIGSERIAL PRIMARY KEY,
 "company_id" INTEGER NOT NULL REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "seed_key" VARCHAR(80),
 "memo_kind" "CreditDebitMemoKind" NOT NULL,
 "memo_type" VARCHAR(150) NOT NULL,
 "normalized_name" VARCHAR(150) NOT NULL,
 "purpose" VARCHAR(500) NOT NULL,
 "default_account" VARCHAR(250) NOT NULL,
 "status" "CreditDebitMemoStatus" NOT NULL DEFAULT 'Active',
 "created_by_user_id" INTEGER,
 "updated_by_user_id" INTEGER,
 "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updated_at" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX "credit_debit_maintenance_company_kind_name_key" ON "credit_debit_maintenance"("company_id", "memo_kind", "normalized_name");
CREATE UNIQUE INDEX "credit_debit_maintenance_company_seed_key" ON "credit_debit_maintenance"("company_id", "seed_key");
CREATE INDEX "credit_debit_maintenance_company_id_status_idx" ON "credit_debit_maintenance"("company_id", "status");

