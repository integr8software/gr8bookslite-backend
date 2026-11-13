CREATE TABLE "warehouse_stock_openings" (
  "id" BIGSERIAL NOT NULL,
  "company_id" INTEGER NOT NULL,
  "warehouse_id" BIGINT NOT NULL,
  "item_id" BIGINT NOT NULL,
  "quantity" DECIMAL(18,6) NOT NULL DEFAULT 0,
  "created_by_user_id" INTEGER,
  "updated_by_user_id" INTEGER,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "warehouse_stock_openings_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "warehouse_stock_openings_company_warehouse_item_key"
  ON "warehouse_stock_openings" ("company_id", "warehouse_id", "item_id");
CREATE INDEX "warehouse_stock_openings_company_item_idx"
  ON "warehouse_stock_openings" ("company_id", "item_id");

ALTER TABLE "warehouse_stock_openings"
  ADD CONSTRAINT "warehouse_stock_openings_warehouse_id_fkey"
  FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "warehouse_stock_openings"
  ADD CONSTRAINT "warehouse_stock_openings_item_id_fkey"
  FOREIGN KEY ("item_id") REFERENCES "item_basic_info"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
