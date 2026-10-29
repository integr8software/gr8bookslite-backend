ALTER TABLE "cash_voucher_source_allocations" ALTER COLUMN "accounts_payable_voucher_detail_id" DROP NOT NULL;
ALTER TABLE "cash_voucher_source_allocations" ADD COLUMN "cash_advance_detail_id" BIGINT;
ALTER TABLE "disbursement_voucher_source_allocations" ALTER COLUMN "accounts_payable_voucher_detail_id" DROP NOT NULL;
ALTER TABLE "disbursement_voucher_source_allocations" ADD COLUMN "cash_advance_detail_id" BIGINT;

ALTER TABLE "cash_voucher_source_allocations" ADD CONSTRAINT "cash_voucher_source_allocations_exactly_one_source_check"
  CHECK (("accounts_payable_voucher_detail_id" IS NOT NULL) <> ("cash_advance_detail_id" IS NOT NULL));
ALTER TABLE "disbursement_voucher_source_allocations" ADD CONSTRAINT "disbursement_voucher_source_allocations_exactly_one_source_check"
  CHECK (("accounts_payable_voucher_detail_id" IS NOT NULL) <> ("cash_advance_detail_id" IS NOT NULL));

CREATE UNIQUE INDEX "cash_voucher_source_allocations_detail_ca_key"
  ON "cash_voucher_source_allocations"("cash_voucher_detail_id", "cash_advance_detail_id");
CREATE INDEX "cash_voucher_source_allocations_ca_detail_idx"
  ON "cash_voucher_source_allocations"("cash_advance_detail_id");
CREATE UNIQUE INDEX "disbursement_voucher_source_allocations_detail_ca_key"
  ON "disbursement_voucher_source_allocations"("disbursement_voucher_detail_id", "cash_advance_detail_id");
CREATE INDEX "disbursement_voucher_source_allocations_ca_detail_idx"
  ON "disbursement_voucher_source_allocations"("cash_advance_detail_id");

ALTER TABLE "cash_voucher_source_allocations" ADD CONSTRAINT "cash_voucher_source_allocations_ca_detail_fkey"
  FOREIGN KEY ("cash_advance_detail_id") REFERENCES "cash_advance_details"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "disbursement_voucher_source_allocations" ADD CONSTRAINT "disbursement_voucher_source_allocations_ca_detail_fkey"
  FOREIGN KEY ("cash_advance_detail_id") REFERENCES "cash_advance_details"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
