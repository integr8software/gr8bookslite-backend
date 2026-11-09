ALTER TABLE "cash_advances" ADD COLUMN "approved_amount" DECIMAL(18,2);
ALTER TABLE "cash_advance_details" ADD COLUMN "approved_amount" DECIMAL(18,2);

ALTER TABLE "cash_advances" ADD CONSTRAINT "cash_advances_approved_amount_check"
  CHECK ("approved_amount" IS NULL OR ("approved_amount" > 0 AND "approved_amount" <= "amount"));
ALTER TABLE "cash_advance_details" ADD CONSTRAINT "cash_advance_details_approved_amount_check"
  CHECK ("approved_amount" IS NULL OR ("approved_amount" >= 0 AND "approved_amount" <= "amount"));
