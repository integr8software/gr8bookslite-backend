ALTER TABLE "bank_reconciliation_lines"
  ADD COLUMN "check_voucher_id" BIGINT,
  ADD COLUMN "check_no" VARCHAR(80);

ALTER TABLE "bank_reconciliation_events"
  ADD COLUMN "check_voucher_id" BIGINT,
  ADD COLUMN "check_no" VARCHAR(80);

CREATE UNIQUE INDEX "bank_reconciliation_lines_check_key"
  ON "bank_reconciliation_lines"("check_voucher_id", "check_no");

ALTER TABLE "bank_reconciliation_lines"
  ADD CONSTRAINT "bank_reconciliation_lines_check_voucher_id_fkey"
  FOREIGN KEY ("check_voucher_id") REFERENCES "disbursement_vouchers"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
