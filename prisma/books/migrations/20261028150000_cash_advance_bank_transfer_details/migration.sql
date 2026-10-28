ALTER TABLE "cash_advances"
  ADD COLUMN "from_bank_id" BIGINT,
  ADD COLUMN "from_account_no" VARCHAR(80),
  ADD COLUMN "to_bank" VARCHAR(120),
  ADD COLUMN "to_account_no" VARCHAR(80);

ALTER TABLE "cash_advance_details"
  ADD COLUMN "disbursement_type_id" BIGINT,
  ADD COLUMN "disbursement_type_snapshot" VARCHAR(250);

CREATE INDEX "cash_advance_details_disbursement_type_idx" ON "cash_advance_details" ("disbursement_type_id");
