-- Fund master (decision 2026-11-27): one accountable petty cash or revolving fund per row, with exactly one
-- active EMPLOYEE custodian, its own responsibility center and fund account. Authorized amount and balances
-- are derived from fund documents, not stored here. Additive only; no existing data changes.
-- CreateEnum
CREATE TYPE "FundClassification" AS ENUM ('PETTY_CASH', 'REVOLVING_FUND');

-- CreateEnum
CREATE TYPE "FundStatus" AS ENUM ('PENDING_FUNDING', 'ACTIVE', 'SUSPENDED', 'CLOSED');

-- CreateTable
CREATE TABLE "funds" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER,
    "fund_code" VARCHAR(80) NOT NULL,
    "fund_name" VARCHAR(150) NOT NULL,
    "classification" "FundClassification" NOT NULL,
    "custodian_party_id" BIGINT NOT NULL,
    "responsibility_center_id" BIGINT NOT NULL,
    "project_id" BIGINT,
    "currency_code" VARCHAR(10) NOT NULL DEFAULT 'PHP',
    "fund_account_id" BIGINT NOT NULL,
    "remarks" VARCHAR(500),
    "status" "FundStatus" NOT NULL DEFAULT 'PENDING_FUNDING',
    "activated_at" TIMESTAMP(3),
    "created_by_user_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by_user_id" INTEGER,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "funds_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "funds_company_status_idx" ON "funds"("company_id", "status");

-- CreateIndex
CREATE INDEX "funds_company_classification_idx" ON "funds"("company_id", "classification");

-- CreateIndex
CREATE INDEX "funds_custodian_party_id_idx" ON "funds"("custodian_party_id");

-- CreateIndex
CREATE UNIQUE INDEX "funds_company_fund_code_key" ON "funds"("company_id", "fund_code");

-- CreateIndex
CREATE UNIQUE INDEX "funds_company_fund_name_key" ON "funds"("company_id", "fund_name");

-- AddForeignKey
ALTER TABLE "funds" ADD CONSTRAINT "funds_custodian_party_id_fkey" FOREIGN KEY ("custodian_party_id") REFERENCES "parties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "funds" ADD CONSTRAINT "funds_responsibility_center_id_fkey" FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "funds" ADD CONSTRAINT "funds_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project_maintenance"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "funds" ADD CONSTRAINT "funds_fund_account_id_fkey" FOREIGN KEY ("fund_account_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

