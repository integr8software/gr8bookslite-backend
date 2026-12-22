-- A Cash Voucher pays cash and has no check (user decision 2026-12-22).
ALTER TABLE "cash_voucher_details" DROP COLUMN "check_date";
ALTER TABLE "cash_voucher_details" DROP COLUMN "check_no";
ALTER TABLE "cash_voucher_details" DROP COLUMN "check_status";
