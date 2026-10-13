ALTER TABLE "accounts_payable_vouchers"
ADD COLUMN "supplier_invoice_no" VARCHAR(120),
ADD COLUMN "supplier_invoice_date" DATE,
ADD COLUMN "payment_schedules" JSONB;

CREATE INDEX "ap_vouchers_company_party_invoice_idx"
ON "accounts_payable_vouchers"("company_id", "party_id", "supplier_invoice_no");
