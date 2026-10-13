/*
  Warnings:

  - You are about to drop the column `expense_account_id` on the `advances_to_suppliers` table. All the data in the column will be lost.
  - You are about to alter the column `account_title_snapshot` on the `advances_to_suppliers` table. The data in that column could be lost. The data in that column will be cast from `VarChar(255)` to `VarChar(250)`.
  - You are about to drop the column `expense_account_id` on the `cash_advances` table. All the data in the column will be lost.
  - You are about to drop the column `expense_type_id` on the `cash_advances` table. All the data in the column will be lost.
  - You are about to drop the column `expense_type_snapshot` on the `cash_advances` table. All the data in the column will be lost.
  - You are about to drop the column `expense_account_id` on the `petty_cash_replenishment_details` table. All the data in the column will be lost.
  - You are about to drop the column `expense_type_id` on the `petty_cash_replenishment_details` table. All the data in the column will be lost.
  - You are about to drop the column `expense_type_snapshot` on the `petty_cash_replenishment_details` table. All the data in the column will be lost.
  - You are about to drop the column `expense_account_id` on the `petty_cash_voucher_details` table. All the data in the column will be lost.
  - You are about to drop the column `expense_account_id` on the `revolving_fund_details` table. All the data in the column will be lost.
  - You are about to drop the column `expense_type_id` on the `revolving_fund_details` table. All the data in the column will be lost.
  - You are about to drop the column `expense_type_snapshot` on the `revolving_fund_details` table. All the data in the column will be lost.
  - You are about to drop the column `expense_account_id` on the `revolving_fund_replenishment_details` table. All the data in the column will be lost.
  - You are about to drop the column `expense_type_id` on the `revolving_fund_replenishment_details` table. All the data in the column will be lost.
  - You are about to drop the column `expense_type_snapshot` on the `revolving_fund_replenishment_details` table. All the data in the column will be lost.

*/
-- DropForeignKey
ALTER TABLE "advances_to_suppliers" DROP CONSTRAINT "advances_to_suppliers_expense_account_id_fkey";

-- DropForeignKey
ALTER TABLE "cash_advances" DROP CONSTRAINT "cash_advances_expense_account_id_fkey";

-- DropForeignKey
ALTER TABLE "cash_advances" DROP CONSTRAINT "cash_advances_expense_type_id_fkey";

-- DropForeignKey
ALTER TABLE "petty_cash_replenishment_details" DROP CONSTRAINT "petty_cash_replenishment_details_expense_account_id_fkey";

-- DropForeignKey
ALTER TABLE "petty_cash_replenishment_details" DROP CONSTRAINT "petty_cash_replenishment_details_expense_type_id_fkey";

-- DropForeignKey
ALTER TABLE "petty_cash_voucher_details" DROP CONSTRAINT "petty_cash_voucher_details_expense_account_id_fkey";

-- DropForeignKey
ALTER TABLE "revolving_fund_details" DROP CONSTRAINT "revolving_fund_details_expense_account_id_fkey";

-- DropForeignKey
ALTER TABLE "revolving_fund_details" DROP CONSTRAINT "revolving_fund_details_expense_type_id_fkey";

-- DropForeignKey
ALTER TABLE "revolving_fund_replenishment_details" DROP CONSTRAINT "revolving_fund_replenishment_details_expense_account_id_fkey";

-- DropForeignKey
ALTER TABLE "revolving_fund_replenishment_details" DROP CONSTRAINT "revolving_fund_replenishment_details_expense_type_id_fkey";

-- DropIndex
DROP INDEX "advances_to_suppliers_expense_account_id_idx";

-- DropIndex
DROP INDEX "cash_advances_expense_account_id_idx";

-- DropIndex
DROP INDEX "cash_advances_expense_type_id_idx";

-- DropIndex
DROP INDEX "petty_cash_replenishment_details_expense_account_id_idx";

-- DropIndex
DROP INDEX "petty_cash_replenishment_details_expense_type_id_idx";

-- DropIndex
DROP INDEX "petty_cash_voucher_details_expense_account_id_idx";

-- DropIndex
DROP INDEX "revolving_fund_details_expense_account_id_idx";

-- DropIndex
DROP INDEX "revolving_fund_details_expense_type_id_idx";

-- DropIndex
DROP INDEX "revolving_fund_replenishment_details_expense_account_id_idx";

-- DropIndex
DROP INDEX "revolving_fund_replenishment_details_expense_type_id_idx";

-- AlterTable
ALTER TABLE "advances_to_suppliers" DROP COLUMN "expense_account_id",
ADD COLUMN     "disbursement_account_id" BIGINT,
ALTER COLUMN "account_code_snapshot" DROP NOT NULL,
ALTER COLUMN "account_title_snapshot" SET DATA TYPE VARCHAR(250);

-- AlterTable
ALTER TABLE "cash_advances" DROP COLUMN "expense_account_id",
DROP COLUMN "expense_type_id",
DROP COLUMN "expense_type_snapshot",
ADD COLUMN     "disbursement_account_id" BIGINT,
ADD COLUMN     "disbursement_type_id" BIGINT,
ADD COLUMN     "disbursement_type_snapshot" VARCHAR(250);

-- AlterTable
ALTER TABLE "petty_cash_replenishment_details" DROP COLUMN "expense_account_id",
DROP COLUMN "expense_type_id",
DROP COLUMN "expense_type_snapshot",
ADD COLUMN     "disbursement_account_id" BIGINT,
ADD COLUMN     "disbursement_type_id" BIGINT,
ADD COLUMN     "disbursement_type_snapshot" VARCHAR(250);

-- AlterTable
ALTER TABLE "petty_cash_voucher_details" DROP COLUMN "expense_account_id",
ADD COLUMN     "disbursement_account_id" BIGINT;

-- AlterTable
ALTER TABLE "revolving_fund_details" DROP COLUMN "expense_account_id",
DROP COLUMN "expense_type_id",
DROP COLUMN "expense_type_snapshot",
ADD COLUMN     "disbursement_account_id" BIGINT,
ADD COLUMN     "disbursement_type_id" BIGINT,
ADD COLUMN     "disbursement_type_snapshot" VARCHAR(250);

-- AlterTable
ALTER TABLE "revolving_fund_replenishment_details" DROP COLUMN "expense_account_id",
DROP COLUMN "expense_type_id",
DROP COLUMN "expense_type_snapshot",
ADD COLUMN     "disbursement_account_id" BIGINT,
ADD COLUMN     "disbursement_type_id" BIGINT,
ADD COLUMN     "disbursement_type_snapshot" VARCHAR(250);

-- CreateIndex
CREATE INDEX "advances_to_suppliers_disbursement_account_id_idx" ON "advances_to_suppliers"("disbursement_account_id");

-- CreateIndex
CREATE INDEX "cash_advances_disbursement_type_id_idx" ON "cash_advances"("disbursement_type_id");

-- CreateIndex
CREATE INDEX "cash_advances_disbursement_account_id_idx" ON "cash_advances"("disbursement_account_id");

-- CreateIndex
CREATE INDEX "petty_cash_replenishment_details_disbursement_type_id_idx" ON "petty_cash_replenishment_details"("disbursement_type_id");

-- CreateIndex
CREATE INDEX "petty_cash_replenishment_details_disbursement_account_id_idx" ON "petty_cash_replenishment_details"("disbursement_account_id");

-- CreateIndex
CREATE INDEX "petty_cash_voucher_details_disbursement_account_id_idx" ON "petty_cash_voucher_details"("disbursement_account_id");

-- CreateIndex
CREATE INDEX "revolving_fund_details_disbursement_type_id_idx" ON "revolving_fund_details"("disbursement_type_id");

-- CreateIndex
CREATE INDEX "revolving_fund_details_disbursement_account_id_idx" ON "revolving_fund_details"("disbursement_account_id");

-- CreateIndex
CREATE INDEX "revolving_fund_replenishment_details_disbursement_type_id_idx" ON "revolving_fund_replenishment_details"("disbursement_type_id");

-- CreateIndex
CREATE INDEX "revolving_fund_replenishment_details_disbursement_account_idx" ON "revolving_fund_replenishment_details"("disbursement_account_id");

-- AddForeignKey
ALTER TABLE "cash_advances" ADD CONSTRAINT "cash_advances_disbursement_type_id_fkey" FOREIGN KEY ("disbursement_type_id") REFERENCES "default_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_advances" ADD CONSTRAINT "cash_advances_disbursement_account_id_fkey" FOREIGN KEY ("disbursement_account_id") REFERENCES "chart_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_voucher_details" ADD CONSTRAINT "petty_cash_voucher_details_disbursement_account_id_fkey" FOREIGN KEY ("disbursement_account_id") REFERENCES "chart_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_replenishment_details" ADD CONSTRAINT "petty_cash_replenishment_details_disbursement_type_id_fkey" FOREIGN KEY ("disbursement_type_id") REFERENCES "default_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_replenishment_details" ADD CONSTRAINT "petty_cash_replenishment_details_disbursement_account_id_fkey" FOREIGN KEY ("disbursement_account_id") REFERENCES "chart_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revolving_fund_details" ADD CONSTRAINT "revolving_fund_details_disbursement_type_id_fkey" FOREIGN KEY ("disbursement_type_id") REFERENCES "default_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revolving_fund_details" ADD CONSTRAINT "revolving_fund_details_disbursement_account_id_fkey" FOREIGN KEY ("disbursement_account_id") REFERENCES "chart_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revolving_fund_replenishment_details" ADD CONSTRAINT "revolving_fund_replenishment_details_disbursement_type_id_fkey" FOREIGN KEY ("disbursement_type_id") REFERENCES "default_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revolving_fund_replenishment_details" ADD CONSTRAINT "revolving_fund_replenishment_details_disbursement_account__fkey" FOREIGN KEY ("disbursement_account_id") REFERENCES "chart_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "advances_to_suppliers" ADD CONSTRAINT "advances_to_suppliers_disbursement_account_id_fkey" FOREIGN KEY ("disbursement_account_id") REFERENCES "chart_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
