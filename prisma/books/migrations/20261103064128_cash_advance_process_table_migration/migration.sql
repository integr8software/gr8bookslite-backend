/*
  Warnings:

  - You are about to drop the column `account_code_snapshot` on the `cash_advances` table. All the data in the column will be lost.
  - You are about to drop the column `account_title_snapshot` on the `cash_advances` table. All the data in the column will be lost.
  - You are about to drop the column `disbursement_account_id` on the `cash_advances` table. All the data in the column will be lost.
  - You are about to drop the column `disbursement_type_id` on the `cash_advances` table. All the data in the column will be lost.
  - You are about to drop the column `disbursement_type_snapshot` on the `cash_advances` table. All the data in the column will be lost.
  - You are about to drop the column `due_date` on the `cash_advances` table. All the data in the column will be lost.
  - You are about to drop the `cash_advance_liquidation_batches` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `cash_advance_liquidation_lines` table. If the table is not empty, all the data it contains will be lost.
  - A unique constraint covering the columns `[cash_voucher_id]` on the table `cash_advance_settlement_documents` will be added. If there are existing duplicate values, this will fail.
  - A unique constraint covering the columns `[disbursement_voucher_id]` on the table `cash_advance_settlement_documents` will be added. If there are existing duplicate values, this will fail.
  - A unique constraint covering the columns `[official_receipt_id]` on the table `cash_advance_settlement_documents` will be added. If there are existing duplicate values, this will fail.
  - A unique constraint covering the columns `[acknowledgement_receipt_id]` on the table `cash_advance_settlement_documents` will be added. If there are existing duplicate values, this will fail.
  - A unique constraint covering the columns `[collection_receipt_id]` on the table `cash_advance_settlement_documents` will be added. If there are existing duplicate values, this will fail.

*/
-- DropForeignKey
ALTER TABLE "cash_advance_liquidation_batches" DROP CONSTRAINT "cash_advance_liquidation_batches_cash_advance_id_fkey";

-- DropForeignKey
ALTER TABLE "cash_advance_liquidation_lines" DROP CONSTRAINT "cash_advance_liquidation_lines_batch_id_fkey";

-- DropForeignKey
ALTER TABLE "cash_advances" DROP CONSTRAINT "cash_advances_disbursement_account_id_fkey";

-- DropForeignKey
ALTER TABLE "cash_advances" DROP CONSTRAINT "cash_advances_disbursement_type_id_fkey";

-- DropIndex
DROP INDEX "cash_advances_disbursement_account_id_idx";

-- DropIndex
DROP INDEX "cash_advances_disbursement_type_id_idx";

-- AlterTable
ALTER TABLE "cash_advance_details" ADD COLUMN     "account_code_snapshot" VARCHAR(80) NOT NULL DEFAULT '',
ADD COLUMN     "account_title_snapshot" VARCHAR(255),
ADD COLUMN     "disbursement_account_id" BIGINT;

-- AlterTable
ALTER TABLE "cash_advance_settlement_documents" ADD COLUMN     "acknowledgement_receipt_id" BIGINT,
ADD COLUMN     "cash_voucher_id" BIGINT,
ADD COLUMN     "collection_receipt_id" BIGINT,
ADD COLUMN     "disbursement_voucher_id" BIGINT,
ADD COLUMN     "official_receipt_id" BIGINT;

-- AlterTable
ALTER TABLE "cash_advances" DROP COLUMN "account_code_snapshot",
DROP COLUMN "account_title_snapshot",
DROP COLUMN "disbursement_account_id",
DROP COLUMN "disbursement_type_id",
DROP COLUMN "disbursement_type_snapshot",
DROP COLUMN "due_date",
ADD COLUMN     "liquidation_term_id" BIGINT,
ADD COLUMN     "liquidation_term_period_snapshot" INTEGER,
ADD COLUMN     "liquidation_term_snapshot" VARCHAR(150),
ADD COLUMN     "liquidation_term_unit_snapshot" "TermDateMode";

-- DropTable
DROP TABLE "cash_advance_liquidation_batches";

-- DropTable
DROP TABLE "cash_advance_liquidation_lines";

-- DropEnum
DROP TYPE "CashAdvanceLiquidationStatus";

-- CreateIndex
CREATE UNIQUE INDEX "cash_advance_settlement_documents_cash_voucher_id_key" ON "cash_advance_settlement_documents"("cash_voucher_id");

-- CreateIndex
CREATE UNIQUE INDEX "cash_advance_settlement_documents_disbursement_voucher_id_key" ON "cash_advance_settlement_documents"("disbursement_voucher_id");

-- CreateIndex
CREATE UNIQUE INDEX "cash_advance_settlement_documents_official_receipt_id_key" ON "cash_advance_settlement_documents"("official_receipt_id");

-- CreateIndex
CREATE UNIQUE INDEX "cash_advance_settlement_documents_acknowledgement_receipt_i_key" ON "cash_advance_settlement_documents"("acknowledgement_receipt_id");

-- CreateIndex
CREATE UNIQUE INDEX "cash_advance_settlement_documents_collection_receipt_id_key" ON "cash_advance_settlement_documents"("collection_receipt_id");

-- CreateIndex
CREATE INDEX "cash_advances_liquidation_term_id_idx" ON "cash_advances"("liquidation_term_id");

-- AddForeignKey
ALTER TABLE "cash_advances" ADD CONSTRAINT "cash_advances_liquidation_term_id_fkey" FOREIGN KEY ("liquidation_term_id") REFERENCES "terms"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_advance_settlement_documents" ADD CONSTRAINT "cash_advance_settlement_documents_cash_voucher_id_fkey" FOREIGN KEY ("cash_voucher_id") REFERENCES "cash_vouchers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_advance_settlement_documents" ADD CONSTRAINT "cash_advance_settlement_documents_disbursement_voucher_id_fkey" FOREIGN KEY ("disbursement_voucher_id") REFERENCES "disbursement_vouchers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_advance_settlement_documents" ADD CONSTRAINT "cash_advance_settlement_documents_official_receipt_id_fkey" FOREIGN KEY ("official_receipt_id") REFERENCES "official_receipts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_advance_settlement_documents" ADD CONSTRAINT "cash_advance_settlement_documents_acknowledgement_receipt__fkey" FOREIGN KEY ("acknowledgement_receipt_id") REFERENCES "acknowledgement_receipts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_advance_settlement_documents" ADD CONSTRAINT "cash_advance_settlement_documents_collection_receipt_id_fkey" FOREIGN KEY ("collection_receipt_id") REFERENCES "collection_receipts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_advance_details" ADD CONSTRAINT "cash_advance_details_disbursement_type_id_fkey" FOREIGN KEY ("disbursement_type_id") REFERENCES "default_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_advance_details" ADD CONSTRAINT "cash_advance_details_disbursement_account_id_fkey" FOREIGN KEY ("disbursement_account_id") REFERENCES "chart_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
