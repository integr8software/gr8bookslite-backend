ALTER TABLE "requests_for_payment"
  ADD COLUMN "to_bank_snapshot" VARCHAR(120),
  ADD COLUMN "to_account_no_snapshot" VARCHAR(120);
