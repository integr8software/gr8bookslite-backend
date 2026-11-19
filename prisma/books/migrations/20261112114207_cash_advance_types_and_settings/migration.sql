/*
  Warnings:

  - You are about to drop the column `liquidation_term_id` on the `parties` table. All the data in the column will be lost.

*/
-- DropForeignKey
ALTER TABLE "parties" DROP CONSTRAINT "parties_liquidation_term_id_fkey";

-- DropIndex
DROP INDEX "parties_liquidation_term_id_idx";

-- AlterTable
ALTER TABLE "cash_advances" ADD COLUMN     "actual_event_date" DATE,
ADD COLUMN     "cash_advance_type_id" BIGINT,
ADD COLUMN     "cash_advance_type_snapshot" JSONB,
ADD COLUMN     "expected_event_date" DATE;

-- AlterTable
ALTER TABLE "parties" DROP COLUMN "liquidation_term_id";

-- CreateTable
CREATE TABLE "cash_advance_types" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "description" VARCHAR(500),
    "liquidation_term_id" BIGINT,
    "limit" DECIMAL(18,2),
    "status" VARCHAR(10) NOT NULL DEFAULT 'ACTIVE',
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cash_advance_types_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "cash_advance_types_company_id_status_idx" ON "cash_advance_types"("company_id", "status");

-- CreateIndex
CREATE INDEX "cash_advance_types_liquidation_term_id_idx" ON "cash_advance_types"("liquidation_term_id");

-- CreateIndex
CREATE UNIQUE INDEX "cash_advance_types_company_id_name_key" ON "cash_advance_types"("company_id", "name");

-- CreateIndex
CREATE INDEX "cash_advances_cash_advance_type_id_idx" ON "cash_advances"("cash_advance_type_id");

-- AddForeignKey
ALTER TABLE "cash_advances" ADD CONSTRAINT "cash_advances_cash_advance_type_id_fkey" FOREIGN KEY ("cash_advance_type_id") REFERENCES "cash_advance_types"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_advance_types" ADD CONSTRAINT "cash_advance_types_liquidation_term_id_fkey" FOREIGN KEY ("liquidation_term_id") REFERENCES "terms"("id") ON DELETE SET NULL ON UPDATE CASCADE;
