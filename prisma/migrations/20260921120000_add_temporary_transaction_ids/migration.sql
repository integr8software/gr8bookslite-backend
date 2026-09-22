ALTER TABLE "purchase_request" ADD COLUMN "temporary_id" VARCHAR(100);
ALTER TABLE "purchase_order" ADD COLUMN "temporary_id" VARCHAR(100);
ALTER TABLE "accounts_payable_vouchers" ADD COLUMN "temporary_id" VARCHAR(100);
ALTER TABLE "disbursement_vouchers" ADD COLUMN "temporary_id" VARCHAR(100);

CREATE INDEX "purchase_request_company_temporary_id_idx" ON "purchase_request"("company_id", "temporary_id");
CREATE INDEX "purchase_order_company_temporary_id_idx" ON "purchase_order"("company_id", "temporary_id");
CREATE INDEX "accounts_payable_vouchers_company_temporary_id_idx" ON "accounts_payable_vouchers"("company_id", "temporary_id");
CREATE INDEX "disbursement_vouchers_company_temporary_id_idx" ON "disbursement_vouchers"("company_id", "temporary_id");
