ALTER TABLE "official_receipts"
  ADD COLUMN "from_bank_id" BIGINT REFERENCES "bank_accounts"("id") ON DELETE SET NULL,
  ADD COLUMN "from_account_no" VARCHAR(120),
  ADD COLUMN "to_bank" VARCHAR(120),
  ADD COLUMN "to_account_no" VARCHAR(120);

ALTER TABLE "collection_receipts"
  ADD COLUMN "from_bank_id" BIGINT REFERENCES "bank_accounts"("id") ON DELETE SET NULL,
  ADD COLUMN "from_account_no" VARCHAR(120),
  ADD COLUMN "to_bank" VARCHAR(120),
  ADD COLUMN "to_account_no" VARCHAR(120);

ALTER TABLE "acknowledgement_receipts"
  ADD COLUMN "from_bank_id" BIGINT REFERENCES "bank_accounts"("id") ON DELETE SET NULL,
  ADD COLUMN "from_account_no" VARCHAR(120),
  ADD COLUMN "to_bank" VARCHAR(120),
  ADD COLUMN "to_account_no" VARCHAR(120);

ALTER TABLE "provisional_receipts"
  ADD COLUMN "from_bank_id" BIGINT REFERENCES "bank_accounts"("id") ON DELETE SET NULL,
  ADD COLUMN "from_account_no" VARCHAR(120),
  ADD COLUMN "to_bank" VARCHAR(120),
  ADD COLUMN "to_account_no" VARCHAR(120);

CREATE INDEX "official_receipts_from_bank_id_idx" ON "official_receipts"("from_bank_id");
CREATE INDEX "collection_receipts_from_bank_id_idx" ON "collection_receipts"("from_bank_id");
CREATE INDEX "acknowledgement_receipts_from_bank_id_idx" ON "acknowledgement_receipts"("from_bank_id");
CREATE INDEX "provisional_receipts_from_bank_id_idx" ON "provisional_receipts"("from_bank_id");
