-- Generated Cash Voucher / Disbursement Voucher lines are marked by kind, not recognised by account title (decision 2026-12-12).
ALTER TABLE "cash_voucher_details" ADD COLUMN "generated_kind" VARCHAR(20);
ALTER TABLE "disbursement_voucher_details" ADD COLUMN "generated_kind" VARCHAR(20);

-- One-time backfill of rows saved before the column existed, from the old title rule. New rows never use titles.
UPDATE "cash_voucher_details" SET "generated_kind" = CASE
    WHEN lower(trim("account_title_snapshot")) = 'input vat' THEN 'input-vat'
    WHEN lower(trim("account_title_snapshot")) = 'expanded withholding tax' THEN 'ewt'
    ELSE 'credit' END
  WHERE lower(trim("account_title_snapshot")) IN ('input vat', 'expanded withholding tax', 'cash on hand', 'cash in bank', 'check cashvoucher clearing', 'online payment clearing')
     OR lower(trim("account_title_snapshot")) LIKE 'cash in bank - %';
UPDATE "disbursement_voucher_details" SET "generated_kind" = CASE
    WHEN lower(trim("account_title_snapshot")) = 'input vat' THEN 'input-vat'
    WHEN lower(trim("account_title_snapshot")) = 'expanded withholding tax' THEN 'ewt'
    ELSE 'credit' END
  WHERE lower(trim("account_title_snapshot")) IN ('input vat', 'expanded withholding tax', 'cash on hand', 'cash in bank', 'check cashvoucher clearing', 'online payment clearing')
     OR lower(trim("account_title_snapshot")) LIKE 'cash in bank - %';
