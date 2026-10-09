-- This cleanup intentionally drops the obsolete Advances to Suppliers detail
-- table; the Petty Cash Voucher parent-key rename below preserves its values.
-- AlterTable
ALTER TABLE "disbursement_vouchers" ALTER COLUMN "temporary_transaction_no" SET DATA TYPE VARCHAR(120);

-- Rename the parent key without dropping its values. Keep this block retryable
-- in case a previous migration attempt stopped after some statements succeeded.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'petty_cash_voucher_details' AND column_name = 'voucher_id'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'petty_cash_voucher_details' AND column_name = 'pcv_id'
  ) THEN
    ALTER TABLE "petty_cash_voucher_details" RENAME COLUMN "voucher_id" TO "pcv_id";
  ELSIF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'petty_cash_voucher_details' AND column_name = 'pcv_id'
  ) THEN
    RAISE EXCEPTION 'Neither voucher_id nor pcv_id exists on petty_cash_voucher_details';
  END IF;

  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'petty_cash_voucher_details'::regclass AND conname = 'petty_cash_voucher_details_voucher_id_fkey')
     AND NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'petty_cash_voucher_details'::regclass AND conname = 'petty_cash_voucher_details_pcv_id_fkey') THEN
    ALTER TABLE "petty_cash_voucher_details" RENAME CONSTRAINT "petty_cash_voucher_details_voucher_id_fkey" TO "petty_cash_voucher_details_pcv_id_fkey";
  ELSIF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'petty_cash_voucher_details'::regclass AND conname = 'petty_cash_voucher_details_pcv_id_fkey') THEN
    ALTER TABLE "petty_cash_voucher_details" ADD CONSTRAINT "petty_cash_voucher_details_pcv_id_fkey"
      FOREIGN KEY ("pcv_id") REFERENCES "petty_cash_vouchers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF to_regclass('petty_cash_voucher_details_voucher_line_key') IS NULL THEN
    CREATE UNIQUE INDEX "petty_cash_voucher_details_voucher_line_key" ON "petty_cash_voucher_details"("pcv_id", "line_number");
  END IF;
END $$;

-- DropTable
DROP TABLE IF EXISTS "advances_to_suppliers_details" CASCADE;
