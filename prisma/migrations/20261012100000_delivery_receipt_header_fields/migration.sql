ALTER TABLE "delivery_receipts"
  ADD COLUMN "party_id" BIGINT,
  ADD COLUMN "party_address_id" BIGINT,
  ADD COLUMN "party_code_snapshot" VARCHAR(80),
  ADD COLUMN "contact_person_snapshot" VARCHAR(255),
  ADD COLUMN "contact_no_snapshot" VARCHAR(40),
  ADD COLUMN "address_snapshot" VARCHAR(500),
  ADD COLUMN "project_id" BIGINT,
  ADD COLUMN "project_code_snapshot" VARCHAR(80),
  ADD COLUMN "project_name_snapshot" VARCHAR(255),
  ADD COLUMN "currency_code" VARCHAR(10) NOT NULL DEFAULT 'PHP',
  ADD COLUMN "exchange_rate" DECIMAL(18,6) NOT NULL DEFAULT 1.00,
  ADD COLUMN "remarks" VARCHAR(500),
  ADD COLUMN "sales_order_id" BIGINT,
  ADD COLUMN "sales_order_no_snapshot" VARCHAR(80),
  ADD COLUMN "sales_order_date_snapshot" DATE,
  ADD COLUMN "pl_no" VARCHAR(120),
  ADD COLUMN "warehouse_id" BIGINT,
  ADD COLUMN "warehouse_name_snapshot" VARCHAR(180),
  ADD COLUMN "term_id" BIGINT,
  ADD COLUMN "terms_snapshot" VARCHAR(150),
  ADD COLUMN "due_date" DATE,
  ADD COLUMN "driver_name" VARCHAR(255),
  ADD COLUMN "plate_no" VARCHAR(80),
  ADD COLUMN "responsibility_center_id" BIGINT,
  ADD COLUMN "responsibility_center_code_snapshot" VARCHAR(50),
  ADD COLUMN "responsibility_center_snapshot" VARCHAR(150);

UPDATE "delivery_receipts"
SET
  "party_code_snapshot" = COALESCE(NULLIF("form_values" ->> 'vceCode', ''), NULLIF("form_values" ->> 'billToCode', '')),
  "contact_person_snapshot" = NULLIF("form_values" ->> 'contactPerson', ''),
  "contact_no_snapshot" = NULLIF("form_values" ->> 'contactNo', ''),
  "address_snapshot" = NULLIF("form_values" ->> 'address', ''),
  "project_code_snapshot" = NULLIF("form_values" ->> 'projectRef', ''),
  "project_name_snapshot" = NULLIF("form_values" ->> 'projectName', ''),
  "currency_code" = COALESCE(NULLIF("form_values" ->> 'currency', ''), 'PHP'),
  "exchange_rate" = CASE
    WHEN "form_values" ->> 'exchangeRate' ~ '^[0-9]+([.][0-9]+)?$' THEN ("form_values" ->> 'exchangeRate')::DECIMAL(18,6)
    ELSE 1.00
  END,
  "remarks" = NULLIF("form_values" ->> 'remarks', ''),
  "sales_order_no_snapshot" = NULLIF("form_values" ->> 'soNo', ''),
  "sales_order_date_snapshot" = CASE
    WHEN "form_values" ->> 'soDate' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN ("form_values" ->> 'soDate')::DATE
    ELSE NULL
  END,
  "pl_no" = NULLIF("form_values" ->> 'plNo', ''),
  "warehouse_name_snapshot" = NULLIF("form_values" ->> 'branch', ''),
  "terms_snapshot" = NULLIF("form_values" ->> 'terms', ''),
  "due_date" = CASE
    WHEN "form_values" ->> 'dueDate' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN ("form_values" ->> 'dueDate')::DATE
    ELSE NULL
  END,
  "driver_name" = NULLIF("form_values" ->> 'driverName', ''),
  "plate_no" = NULLIF("form_values" ->> 'plateNo', ''),
  "responsibility_center_code_snapshot" = NULLIF("form_values" ->> 'resCenter', '');

UPDATE "delivery_receipts" AS dr
SET "party_id" = (
  SELECT p."id"
  FROM "parties" AS p
  WHERE p."company_id" = dr."company_id"
    AND p."party_code_no" = dr."party_code_snapshot"
  LIMIT 1
)
WHERE dr."party_code_snapshot" IS NOT NULL;

UPDATE "delivery_receipts" AS dr
SET "party_address_id" = (
  SELECT pa."id"
  FROM "party_addresses" AS pa
  WHERE pa."party_id" = dr."party_id"
    AND LOWER(TRIM(CONCAT_WS(', ', NULLIF(TRIM(pa."address_line_1"), ''), NULLIF(TRIM(pa."address_line_2"), ''), NULLIF(TRIM(pa."barangay"), ''), NULLIF(TRIM(pa."city_municipality"), ''), NULLIF(TRIM(pa."province"), ''), NULLIF(TRIM(pa."region"), '')))) = LOWER(TRIM(dr."address_snapshot"))
  ORDER BY pa."is_billing" DESC, pa."is_default" DESC, pa."id"
  LIMIT 1
)
WHERE dr."party_id" IS NOT NULL AND dr."address_snapshot" IS NOT NULL;

UPDATE "delivery_receipts" AS dr
SET "project_id" = (
  SELECT p."id"
  FROM "project_maintenance" AS p
  WHERE p."company_id" = dr."company_id"
    AND ((dr."project_code_snapshot" IS NOT NULL AND p."project_code" = dr."project_code_snapshot")
      OR (dr."project_name_snapshot" IS NOT NULL AND p."project_name" = dr."project_name_snapshot"))
  ORDER BY CASE WHEN p."project_code" = dr."project_code_snapshot" THEN 0 ELSE 1 END
  LIMIT 1
)
WHERE dr."project_code_snapshot" IS NOT NULL OR dr."project_name_snapshot" IS NOT NULL;

UPDATE "delivery_receipts" AS dr
SET "sales_order_id" = (
  SELECT so."id"
  FROM "sales_orders" AS so
  WHERE so."company_id" = dr."company_id"
    AND so."branch_unit_id" = dr."branch_unit_id"
    AND so."transaction_no" = dr."sales_order_no_snapshot"
  LIMIT 1
)
WHERE dr."sales_order_no_snapshot" IS NOT NULL;

UPDATE "delivery_receipts" AS dr
SET "warehouse_id" = (
  SELECT w."id"
  FROM "warehouses" AS w
  WHERE w."company_id" = dr."company_id"
    AND (w."name" = dr."warehouse_name_snapshot" OR w."code" = dr."warehouse_name_snapshot")
  ORDER BY CASE WHEN w."name" = dr."warehouse_name_snapshot" THEN 0 ELSE 1 END
  LIMIT 1
)
WHERE dr."warehouse_name_snapshot" IS NOT NULL;

UPDATE "delivery_receipts" AS dr
SET "term_id" = (
  SELECT t."id"
  FROM "terms" AS t
  WHERE t."company_id" = dr."company_id"
    AND t."name" = dr."terms_snapshot"
  ORDER BY t."id"
  LIMIT 1
)
WHERE dr."terms_snapshot" IS NOT NULL;

UPDATE "delivery_receipts" AS dr
SET "responsibility_center_id" = (
  SELECT rc."id"
  FROM "responsibility_centers" AS rc
  WHERE rc."company_id" = dr."company_id"
    AND (rc."code" = dr."responsibility_center_code_snapshot" OR rc."name" = dr."responsibility_center_code_snapshot")
  ORDER BY CASE WHEN rc."code" = dr."responsibility_center_code_snapshot" THEN 0 ELSE 1 END
  LIMIT 1
)
WHERE dr."responsibility_center_code_snapshot" IS NOT NULL;

UPDATE "delivery_receipts" AS dr
SET "project_code_snapshot" = COALESCE(dr."project_code_snapshot", p."project_code"),
    "project_name_snapshot" = COALESCE(dr."project_name_snapshot", p."project_name")
FROM "project_maintenance" AS p
WHERE p."id" = dr."project_id";

UPDATE "delivery_receipts" AS dr
SET "warehouse_name_snapshot" = COALESCE(dr."warehouse_name_snapshot", w."name")
FROM "warehouses" AS w
WHERE w."id" = dr."warehouse_id";

UPDATE "delivery_receipts" AS dr
SET "terms_snapshot" = COALESCE(dr."terms_snapshot", t."name")
FROM "terms" AS t
WHERE t."id" = dr."term_id";

UPDATE "delivery_receipts" AS dr
SET "responsibility_center_snapshot" = COALESCE(dr."responsibility_center_snapshot", rc."name"),
    "responsibility_center_code_snapshot" = COALESCE(dr."responsibility_center_code_snapshot", rc."code")
FROM "responsibility_centers" AS rc
WHERE rc."id" = dr."responsibility_center_id";

UPDATE "delivery_receipts" AS dr
SET "sales_order_date_snapshot" = COALESCE(dr."sales_order_date_snapshot", so."order_date")
FROM "sales_orders" AS so
WHERE so."id" = dr."sales_order_id";

CREATE INDEX "delivery_receipts_party_id_idx" ON "delivery_receipts"("party_id");
CREATE INDEX "delivery_receipts_party_address_id_idx" ON "delivery_receipts"("party_address_id");
CREATE INDEX "delivery_receipts_project_id_idx" ON "delivery_receipts"("project_id");
CREATE INDEX "delivery_receipts_sales_order_id_idx" ON "delivery_receipts"("sales_order_id");
CREATE INDEX "delivery_receipts_warehouse_id_idx" ON "delivery_receipts"("warehouse_id");
CREATE INDEX "delivery_receipts_term_id_idx" ON "delivery_receipts"("term_id");
CREATE INDEX "delivery_receipts_responsibility_center_id_idx" ON "delivery_receipts"("responsibility_center_id");

ALTER TABLE "delivery_receipts"
  ADD CONSTRAINT "delivery_receipts_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "delivery_receipts_party_address_id_fkey" FOREIGN KEY ("party_address_id") REFERENCES "party_addresses"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "delivery_receipts_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project_maintenance"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "delivery_receipts_sales_order_id_fkey" FOREIGN KEY ("sales_order_id") REFERENCES "sales_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "delivery_receipts_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "delivery_receipts_term_id_fkey" FOREIGN KEY ("term_id") REFERENCES "terms"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "delivery_receipts_responsibility_center_id_fkey" FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
