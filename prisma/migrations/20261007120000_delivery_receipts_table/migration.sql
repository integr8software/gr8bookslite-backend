CREATE TABLE "delivery_receipts" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "transaction_no" VARCHAR(80) NOT NULL,
    "temporary_id" VARCHAR(100),
    "customer_name" VARCHAR(255) NOT NULL,
    "document_date" DATE NOT NULL,
    "delivery_date" DATE NOT NULL,
    "total_quantity" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "status" VARCHAR(40) NOT NULL DEFAULT 'Draft',
    "form_values" JSONB NOT NULL,
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "delivery_receipts_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "delivery_receipts_company_branch_transaction_no_key"
ON "delivery_receipts"("company_id", "branch_unit_id", "transaction_no");

CREATE INDEX "delivery_receipts_company_temporary_id_idx"
ON "delivery_receipts"("company_id", "temporary_id");

CREATE INDEX "delivery_receipts_company_branch_status_idx"
ON "delivery_receipts"("company_id", "branch_unit_id", "status");

CREATE INDEX "delivery_receipts_company_document_date_idx"
ON "delivery_receipts"("company_id", "document_date");

ALTER TABLE "delivery_receipts"
ADD CONSTRAINT "delivery_receipts_company_id_fkey"
FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "delivery_receipts"
ADD CONSTRAINT "delivery_receipts_branch_unit_id_fkey"
FOREIGN KEY ("branch_unit_id") REFERENCES "company_units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
