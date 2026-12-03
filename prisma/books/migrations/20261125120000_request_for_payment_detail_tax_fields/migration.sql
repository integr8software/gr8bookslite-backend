-- Request for Payment detail lines gain the Petty Cash Voucher line fields:
-- supplier/payee, disbursement type and account, VAT type/amounts and EWT code.
-- Additive only: every new column is nullable or has a zero default.
ALTER TABLE "request_for_payment_details"
  ADD COLUMN "party_id" BIGINT,
  ADD COLUMN "party_code_snapshot" VARCHAR(80),
  ADD COLUMN "party_name_snapshot" VARCHAR(255),
  ADD COLUMN "disbursement_type_id" BIGINT,
  ADD COLUMN "disbursement_type_snapshot" VARCHAR(250),
  ADD COLUMN "disbursement_account_id" BIGINT,
  ADD COLUMN "account_code_snapshot" VARCHAR(80),
  ADD COLUMN "account_title_snapshot" VARCHAR(250),
  ADD COLUMN "vat_type_id" INTEGER,
  ADD COLUMN "vat_percent" DECIMAL(8,4) NOT NULL DEFAULT 0,
  ADD COLUMN "vat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
  ADD COLUMN "net_of_vat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
  ADD COLUMN "atc_id" INTEGER;

CREATE INDEX "request_for_payment_details_party_id_idx" ON "request_for_payment_details"("party_id");
CREATE INDEX "request_for_payment_details_disbursement_type_id_idx" ON "request_for_payment_details"("disbursement_type_id");
CREATE INDEX "request_for_payment_details_disbursement_account_id_idx" ON "request_for_payment_details"("disbursement_account_id");
CREATE INDEX "request_for_payment_details_vat_type_id_idx" ON "request_for_payment_details"("vat_type_id");
CREATE INDEX "request_for_payment_details_atc_id_idx" ON "request_for_payment_details"("atc_id");

ALTER TABLE "request_for_payment_details" ADD CONSTRAINT "request_for_payment_details_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "request_for_payment_details" ADD CONSTRAINT "request_for_payment_details_disbursement_type_id_fkey" FOREIGN KEY ("disbursement_type_id") REFERENCES "default_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "request_for_payment_details" ADD CONSTRAINT "request_for_payment_details_disbursement_account_id_fkey" FOREIGN KEY ("disbursement_account_id") REFERENCES "chart_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "request_for_payment_details" ADD CONSTRAINT "request_for_payment_details_vat_type_id_fkey" FOREIGN KEY ("vat_type_id") REFERENCES "taxes"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "request_for_payment_details" ADD CONSTRAINT "request_for_payment_details_atc_id_fkey" FOREIGN KEY ("atc_id") REFERENCES "taxes"("id") ON DELETE SET NULL ON UPDATE CASCADE;
