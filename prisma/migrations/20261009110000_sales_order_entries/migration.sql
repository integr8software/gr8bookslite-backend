CREATE TABLE "sales_order_entries" (
    "id" BIGSERIAL NOT NULL,
    "sales_order_id" BIGINT NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "line_no" INTEGER NOT NULL,
    "item_id" VARCHAR(100),
    "item_code" VARCHAR(80),
    "barcode" VARCHAR(80),
    "item_name" VARCHAR(255) NOT NULL DEFAULT '',
    "item_category" VARCHAR(150),
    "quantity" DECIMAL(18,6) NOT NULL DEFAULT 0,
    "uom" VARCHAR(40),
    "item_price" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "gross_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "discount_maintenance_id" BIGINT,
    "discount_value_type" VARCHAR(20) NOT NULL DEFAULT 'PERCENTAGE',
    "discount_rate" DECIMAL(9,4) NOT NULL DEFAULT 0,
    "discount_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "gross_after_discount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "vatable" BOOLEAN NOT NULL DEFAULT false,
    "vat_inclusive" BOOLEAN NOT NULL DEFAULT false,
    "vat_type" VARCHAR(80),
    "vat_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "ewt_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "net_of_vat_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "net_amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "responsibility_center" VARCHAR(150),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "sales_order_entries_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "sales_order_entries_sales_order_id_fkey"
        FOREIGN KEY ("sales_order_id") REFERENCES "sales_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "sales_order_entries_company_id_fkey"
        FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "sales_order_entries_branch_unit_id_fkey"
        FOREIGN KEY ("branch_unit_id") REFERENCES "company_units"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "sales_order_entries_discount_maintenance_id_fkey"
        FOREIGN KEY ("discount_maintenance_id") REFERENCES "discounts"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "sales_order_entries_order_line_no_key"
    ON "sales_order_entries"("sales_order_id", "line_no");
CREATE INDEX "sales_order_entries_company_id_idx"
    ON "sales_order_entries"("company_id");
CREATE INDEX "sales_order_entries_branch_unit_id_idx"
    ON "sales_order_entries"("branch_unit_id");
CREATE INDEX "sales_order_entries_discount_maintenance_id_idx"
    ON "sales_order_entries"("discount_maintenance_id");

WITH raw_items AS (
    SELECT
        o."id" AS sales_order_id,
        o."company_id" AS company_id,
        o."branch_unit_id" AS branch_unit_id,
        item.ordinality::INTEGER AS line_no,
        item.value,
        COALESCE(NULLIF(item.value ->> 'quantity', '')::DECIMAL, 0) AS quantity,
        COALESCE(NULLIF(item.value ->> 'itemPrice', '')::DECIMAL, 0) AS item_price,
        COALESCE(LOWER(item.value ->> 'vatable') = 'true', false) AS vatable,
        COALESCE(LOWER(item.value ->> 'vatInclusive') = 'true', false) AS vat_inclusive,
        COALESCE(NULLIF(item.value ->> 'ewtAmount', '')::DECIMAL, 0) AS ewt_amount,
        NULLIF(item.value ->> 'discountMaintenanceId', '') AS discount_id_text
    FROM "sales_orders" AS o
    CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN jsonb_typeof(o."form_values" -> 'items') = 'array'
             THEN o."form_values" -> 'items' ELSE '[]'::jsonb END
    ) WITH ORDINALITY AS item(value, ordinality)
    WHERE o."deleted_at" IS NULL
), linked_items AS (
    SELECT
        raw_items.*,
        discount."id" AS discount_maintenance_id,
        CASE
            WHEN discount."value_type"::TEXT IN ('FIXED', 'PERCENTAGE') THEN discount."value_type"::TEXT
            WHEN UPPER(COALESCE(raw_items.value ->> 'discountValueType', '')) = 'FIXED' THEN 'FIXED'
            WHEN COALESCE(NULLIF(raw_items.value ->> 'discountPercent', '')::DECIMAL, 0) > 0 THEN 'PERCENTAGE'
            WHEN COALESCE(NULLIF(raw_items.value ->> 'discountAmount', '')::DECIMAL, 0) > 0 THEN 'FIXED'
            ELSE 'PERCENTAGE'
        END AS discount_value_type,
        CASE
            WHEN discount."value_type"::TEXT = 'PERCENTAGE' THEN discount."value"
            ELSE COALESCE(NULLIF(raw_items.value ->> 'discountPercent', '')::DECIMAL, 0)
        END AS discount_rate,
        CASE
            WHEN discount."value_type"::TEXT = 'FIXED' THEN discount."value"
            ELSE COALESCE(NULLIF(raw_items.value ->> 'discountAmount', '')::DECIMAL, 0)
        END AS fixed_discount
    FROM raw_items
    LEFT JOIN "discounts" AS discount
      ON discount."id" = CASE
          WHEN raw_items.discount_id_text ~ '^[0-9]{1,18}$' THEN raw_items.discount_id_text::BIGINT
          ELSE NULL
      END
     AND discount."company_id" = raw_items.company_id
     AND discount."type"::TEXT = 'SALES'
     AND discount."deleted_at" IS NULL
), line_calculations AS (
    SELECT
        linked_items.*,
        quantity * item_price AS gross_amount,
        CASE WHEN discount_value_type = 'FIXED'
             THEN LEAST(GREATEST(fixed_discount, 0), quantity * item_price)
             ELSE (quantity * item_price) * LEAST(GREATEST(discount_rate, 0), 100) / 100
        END AS discount_amount
    FROM linked_items
), discounted_items AS (
    SELECT line_calculations.*,
           GREATEST(gross_amount - discount_amount, 0) AS gross_after_discount
    FROM line_calculations
), taxed_items AS (
    SELECT discounted_items.*,
           CASE WHEN vatable
                THEN ROUND(CASE WHEN vat_inclusive
                                THEN gross_after_discount - gross_after_discount / 1.12
                                ELSE gross_after_discount * 0.12 END, 2)
                ELSE 0 END AS vat_amount
    FROM discounted_items
)
INSERT INTO "sales_order_entries" (
    "sales_order_id", "company_id", "branch_unit_id", "line_no", "item_id", "item_code", "barcode",
    "item_name", "item_category", "quantity", "uom", "item_price", "gross_amount", "discount_maintenance_id",
    "discount_value_type", "discount_rate", "discount_amount", "gross_after_discount", "vatable", "vat_inclusive",
    "vat_type", "vat_amount", "ewt_amount", "net_of_vat_amount", "net_amount", "responsibility_center", "updated_at"
)
SELECT
    sales_order_id, company_id, branch_unit_id, line_no,
    NULLIF(value ->> 'itemId', ''), NULLIF(value ->> 'itemCode', ''), NULLIF(value ->> 'barcode', ''),
    COALESCE(value ->> 'itemName', value ->> 'description', ''), NULLIF(value ->> 'itemCategory', ''),
    quantity, NULLIF(value ->> 'uom', ''), item_price, gross_amount, discount_maintenance_id,
    discount_value_type, CASE WHEN discount_value_type = 'PERCENTAGE' THEN LEAST(GREATEST(discount_rate, 0), 100) ELSE 0 END,
    discount_amount, gross_after_discount, vatable, vat_inclusive, NULLIF(value ->> 'vatType', ''), vat_amount,
    ewt_amount,
    CASE WHEN vat_inclusive THEN gross_after_discount - vat_amount ELSE gross_after_discount END,
    (CASE WHEN vat_inclusive THEN gross_after_discount ELSE gross_after_discount + vat_amount END) - ewt_amount,
    NULLIF(value ->> 'responsibilityCenter', ''), CURRENT_TIMESTAMP
FROM taxed_items;
