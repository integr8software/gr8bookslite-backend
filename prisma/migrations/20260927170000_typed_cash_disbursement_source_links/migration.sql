ALTER TABLE "petty_cash_replenishment_details"
  ADD COLUMN "petty_cash_voucher_id" BIGINT;

ALTER TABLE "revolving_fund_replenishment_details"
  ADD COLUMN "revolving_fund_id" BIGINT;

CREATE INDEX "petty_cash_replenishment_details_pcv_id_idx"
  ON "petty_cash_replenishment_details"("petty_cash_voucher_id");
CREATE INDEX "revolving_fund_replenishment_details_rf_id_idx"
  ON "revolving_fund_replenishment_details"("revolving_fund_id");

ALTER TABLE "petty_cash_replenishment_details"
  ADD CONSTRAINT "petty_cash_replenishment_details_pcv_id_fkey"
  FOREIGN KEY ("petty_cash_voucher_id") REFERENCES "petty_cash_vouchers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "revolving_fund_replenishment_details"
  ADD CONSTRAINT "revolving_fund_replenishment_details_rf_id_fkey"
  FOREIGN KEY ("revolving_fund_id") REFERENCES "revolving_funds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

UPDATE "petty_cash_replenishment_details" AS detail
SET "petty_cash_voucher_id" = voucher."id"
FROM "petty_cash_vouchers" AS voucher
WHERE detail."company_id" = voucher."company_id"
  AND trim(regexp_replace(coalesce(detail."petty_cash_no", ''), '^PCV:', '', 'i')) = voucher."transaction_no";

UPDATE "revolving_fund_replenishment_details" AS detail
SET "revolving_fund_id" = fund."id"
FROM "revolving_funds" AS fund
WHERE detail."company_id" = fund."company_id"
  AND trim(regexp_replace(coalesce(detail."revolving_fund_no", ''), '^RF:', '', 'i')) = fund."transaction_no";

CREATE TABLE "cash_voucher_source_allocations" (
  "id" BIGSERIAL NOT NULL,
  "cash_voucher_detail_id" BIGINT NOT NULL,
  "accounts_payable_voucher_detail_id" BIGINT NOT NULL,
  "amount_applied" DECIMAL(18,2) NOT NULL,
  CONSTRAINT "cash_voucher_source_allocations_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "cash_voucher_source_allocations_detail_source_key"
  ON "cash_voucher_source_allocations"("cash_voucher_detail_id", "accounts_payable_voucher_detail_id");
CREATE INDEX "cash_voucher_source_allocations_source_detail_idx"
  ON "cash_voucher_source_allocations"("accounts_payable_voucher_detail_id");
ALTER TABLE "cash_voucher_source_allocations"
  ADD CONSTRAINT "cash_voucher_source_allocations_cv_detail_fkey"
  FOREIGN KEY ("cash_voucher_detail_id") REFERENCES "cash_voucher_details"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "cash_voucher_source_allocations_apv_detail_fkey"
  FOREIGN KEY ("accounts_payable_voucher_detail_id") REFERENCES "accounts_payable_voucher_details"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "disbursement_voucher_source_allocations" (
  "id" BIGSERIAL NOT NULL,
  "disbursement_voucher_detail_id" BIGINT NOT NULL,
  "accounts_payable_voucher_detail_id" BIGINT NOT NULL,
  "amount_applied" DECIMAL(18,2) NOT NULL,
  CONSTRAINT "disbursement_voucher_source_allocations_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "disbursement_voucher_source_allocations_detail_source_key"
  ON "disbursement_voucher_source_allocations"("disbursement_voucher_detail_id", "accounts_payable_voucher_detail_id");
CREATE INDEX "disbursement_voucher_source_allocations_source_detail_idx"
  ON "disbursement_voucher_source_allocations"("accounts_payable_voucher_detail_id");
ALTER TABLE "disbursement_voucher_source_allocations"
  ADD CONSTRAINT "disbursement_voucher_source_allocations_dv_detail_fkey"
  FOREIGN KEY ("disbursement_voucher_detail_id") REFERENCES "disbursement_voucher_details"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "disbursement_voucher_source_allocations_apv_detail_fkey"
  FOREIGN KEY ("accounts_payable_voucher_detail_id") REFERENCES "accounts_payable_voucher_details"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

INSERT INTO "cash_voucher_source_allocations" ("cash_voucher_detail_id", "accounts_payable_voucher_detail_id", "amount_applied")
SELECT detail."id", source."id", coalesce(nullif(detail."net_payable_amount", 0), nullif(detail."debit", 0), detail."gross_amount")
FROM "cash_voucher_details" AS detail
JOIN "cash_vouchers" AS voucher ON voucher."id" = detail."cv_id"
JOIN "accounts_payable_voucher_details" AS source
  ON detail."reference_id" ~ '^[0-9]+$' AND source."id" = detail."reference_id"::BIGINT
WHERE lower(coalesce(voucher."reference_module", '')) = lower('Accounts Payable Voucher')
  AND coalesce(nullif(detail."net_payable_amount", 0), nullif(detail."debit", 0), detail."gross_amount") > 0;

INSERT INTO "disbursement_voucher_source_allocations" ("disbursement_voucher_detail_id", "accounts_payable_voucher_detail_id", "amount_applied")
SELECT detail."id", source."id", coalesce(nullif(detail."net_payable_amount", 0), nullif(detail."debit", 0), detail."gross_amount")
FROM "disbursement_voucher_details" AS detail
JOIN "disbursement_vouchers" AS voucher ON voucher."id" = detail."dv_id"
JOIN "accounts_payable_voucher_details" AS source
  ON detail."reference_id" ~ '^[0-9]+$' AND source."id" = detail."reference_id"::BIGINT
WHERE lower(coalesce(voucher."reference_module", '')) = lower('Accounts Payable Voucher')
  AND coalesce(nullif(detail."net_payable_amount", 0), nullif(detail."debit", 0), detail."gross_amount") > 0;
