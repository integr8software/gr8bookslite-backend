CREATE TABLE "service_quotations" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "transaction_no" VARCHAR(80) NOT NULL,
    "temporary_id" VARCHAR(100),
    "customer_name" VARCHAR(255) NOT NULL,
    "quotation_date" DATE NOT NULL,
    "gross_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "status" VARCHAR(40) NOT NULL DEFAULT 'DRAFT',
    "approved_at" TIMESTAMP(3),
    "form_values" JSONB NOT NULL,
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "service_quotations_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "service_quotations_company_branch_transaction_no_key"
ON "service_quotations"("company_id", "branch_unit_id", "transaction_no");

CREATE INDEX "service_quotations_company_branch_status_idx"
ON "service_quotations"("company_id", "branch_unit_id", "status");

CREATE INDEX "service_quotations_company_branch_quotation_date_idx"
ON "service_quotations"("company_id", "branch_unit_id", "quotation_date");
