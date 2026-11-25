-- Built-in Default Disbursement Method for Cash Advance Types. 'CASH' means the default is Cash
-- (released through a Cash Voucher) instead of a Payment Type. Existing rows stay null.
ALTER TABLE "cash_advance_types"
  ADD COLUMN "default_disbursement_method" VARCHAR(20);
