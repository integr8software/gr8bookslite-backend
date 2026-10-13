CREATE TABLE "sales_orders" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "transaction_no" VARCHAR(80) NOT NULL,
    "temporary_id" VARCHAR(100),
    "customer_name" VARCHAR(255) NOT NULL,
    "order_date" DATE NOT NULL,
    "gross_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "status" VARCHAR(40) NOT NULL DEFAULT 'Open',
    "form_values" JSONB NOT NULL,
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "sales_orders_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "sales_orders_company_branch_transaction_no_key"
ON "sales_orders"("company_id", "branch_unit_id", "transaction_no");

CREATE INDEX "sales_orders_company_temporary_id_idx"
ON "sales_orders"("company_id", "temporary_id");

CREATE INDEX "sales_orders_company_branch_status_idx"
ON "sales_orders"("company_id", "branch_unit_id", "status");

CREATE INDEX "sales_orders_company_order_date_idx"
ON "sales_orders"("company_id", "order_date");

ALTER TABLE "sales_orders"
ADD CONSTRAINT "sales_orders_company_id_fkey"
FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "sales_orders"
ADD CONSTRAINT "sales_orders_branch_unit_id_fkey"
FOREIGN KEY ("branch_unit_id") REFERENCES "company_units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
