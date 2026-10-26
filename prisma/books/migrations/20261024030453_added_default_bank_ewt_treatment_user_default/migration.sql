-- DropForeignKey
ALTER TABLE "acknowledgement_receipts" DROP CONSTRAINT "acknowledgement_receipts_from_bank_id_fkey";

-- DropForeignKey
ALTER TABLE "collection_receipts" DROP CONSTRAINT "collection_receipts_from_bank_id_fkey";

-- DropForeignKey
ALTER TABLE "official_receipts" DROP CONSTRAINT "official_receipts_from_bank_id_fkey";

-- DropForeignKey
ALTER TABLE "provisional_receipts" DROP CONSTRAINT "provisional_receipts_from_bank_id_fkey";

-- AlterTable
ALTER TABLE "accounts_payable_voucher_details" RENAME COLUMN "ewt" TO "atc";
ALTER TABLE "accounts_payable_voucher_details" RENAME COLUMN "ewt_percent" TO "atc_percent";
ALTER TABLE "accounts_payable_voucher_details" RENAME COLUMN "ewt_amount" TO "atc_amount";
ALTER TABLE "accounts_payable_voucher_details" ADD COLUMN "atc_treatment" VARCHAR(20) NOT NULL DEFAULT 'None';
UPDATE "accounts_payable_voucher_details" SET "atc_treatment" = 'Inclusive' WHERE "atc_amount" <> 0;

-- AlterTable
ALTER TABLE "acknowledgement_receipt_details" ADD COLUMN     "check_date" VARCHAR(10),
ADD COLUMN     "check_no" VARCHAR(120);

-- AlterTable
ALTER TABLE "acknowledgement_receipts" ADD COLUMN     "is_multi_check_number" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "cash_voucher_details" ADD COLUMN "atc_treatment" VARCHAR(20) NOT NULL DEFAULT 'None';
UPDATE "cash_voucher_details" SET "atc_treatment" = 'Inclusive' WHERE "atc_amount" <> 0;

-- AlterTable
ALTER TABLE "collection_receipt_details" ADD COLUMN     "check_date" VARCHAR(10),
ADD COLUMN     "check_no" VARCHAR(120);

-- AlterTable
ALTER TABLE "collection_receipts" ADD COLUMN     "is_multi_check_number" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "disbursement_voucher_details" ADD COLUMN "atc_treatment" VARCHAR(20) NOT NULL DEFAULT 'None';
UPDATE "disbursement_voucher_details" SET "atc_treatment" = 'Inclusive' WHERE "atc_amount" <> 0;

-- AlterTable
ALTER TABLE "official_receipt_details" ADD COLUMN     "check_date" VARCHAR(10),
ADD COLUMN     "check_no" VARCHAR(120);

-- AlterTable
ALTER TABLE "official_receipts" ADD COLUMN     "is_multi_check_number" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "parties" ADD COLUMN     "default_bank" VARCHAR(255),
ADD COLUMN     "default_bank_account_no" VARCHAR(120),
ADD COLUMN     "default_tax_treatment" VARCHAR(20) NOT NULL DEFAULT 'None',
ADD COLUMN     "pending_user_verification" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "petty_cash_replenishment_details" ADD COLUMN "atc_treatment" VARCHAR(20) NOT NULL DEFAULT 'None';
UPDATE "petty_cash_replenishment_details" SET "atc_treatment" = 'Inclusive' WHERE "atc_amount" <> 0;

-- AlterTable
ALTER TABLE "petty_cash_voucher_details" ADD COLUMN "atc_treatment" VARCHAR(20) NOT NULL DEFAULT 'None';
UPDATE "petty_cash_voucher_details" SET "atc_treatment" = 'Inclusive' WHERE "atc_amount" <> 0;

-- AlterTable
ALTER TABLE "provisional_receipt_details" ADD COLUMN     "check_date" VARCHAR(10),
ADD COLUMN     "check_no" VARCHAR(120);

-- AlterTable
ALTER TABLE "provisional_receipts" ADD COLUMN     "is_multi_check_number" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "request_for_payment_details" ADD COLUMN     "atc_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
ADD COLUMN     "atc_percent" DECIMAL(8,4) NOT NULL DEFAULT 0,
ADD COLUMN     "atc_treatment" VARCHAR(20) NOT NULL DEFAULT 'None',
ADD COLUMN     "gross_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
ADD COLUMN     "total_amount" DECIMAL(18,2) NOT NULL DEFAULT 0;
UPDATE "request_for_payment_details" SET "gross_amount" = "amount", "total_amount" = "amount";

-- AddForeignKey
ALTER TABLE "official_receipts" ADD CONSTRAINT "official_receipts_from_bank_id_fkey" FOREIGN KEY ("from_bank_id") REFERENCES "bank_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collection_receipts" ADD CONSTRAINT "collection_receipts_from_bank_id_fkey" FOREIGN KEY ("from_bank_id") REFERENCES "bank_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "acknowledgement_receipts" ADD CONSTRAINT "acknowledgement_receipts_from_bank_id_fkey" FOREIGN KEY ("from_bank_id") REFERENCES "bank_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "provisional_receipts" ADD CONSTRAINT "provisional_receipts_from_bank_id_fkey" FOREIGN KEY ("from_bank_id") REFERENCES "bank_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
