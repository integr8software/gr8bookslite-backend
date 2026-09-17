-- CreateEnum
CREATE TYPE "TermType" AS ENUM ('ADVANCE_PAYMENT', 'CASH_ON_DELIVERY', 'CASH', 'CREDIT');

-- AlterTable
ALTER TABLE "terms" ADD COLUMN     "term_type" "TermType" NOT NULL DEFAULT 'CREDIT';

-- CreateIndex
CREATE INDEX "terms_company_term_type_idx" ON "terms"("company_id", "term_type");
