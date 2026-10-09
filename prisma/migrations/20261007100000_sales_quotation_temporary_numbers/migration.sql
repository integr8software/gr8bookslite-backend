ALTER TABLE "sales_quotations"
ADD COLUMN "temporary_id" VARCHAR(100);

CREATE INDEX "sales_quotations_company_temporary_id_idx"
ON "sales_quotations"("company_id", "temporary_id");
