CREATE TABLE "sales_quotation_entries" (
    "id" BIGSERIAL NOT NULL,
    "sales_quotation_id" BIGINT NOT NULL,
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
    CONSTRAINT "sales_quotation_entries_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "sales_quotation_entries_sales_quotation_id_fkey"
        FOREIGN KEY ("sales_quotation_id") REFERENCES "sales_quotations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "sales_quotation_entries_company_id_fkey"
        FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "sales_quotation_entries_branch_unit_id_fkey"
        FOREIGN KEY ("branch_unit_id") REFERENCES "company_units"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "sales_quotation_entries_discount_maintenance_id_fkey"
        FOREIGN KEY ("discount_maintenance_id") REFERENCES "discounts"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "sales_quotation_entries_quotation_line_no_key"
    ON "sales_quotation_entries"("sales_quotation_id", "line_no");
CREATE INDEX "sales_quotation_entries_company_id_idx"
    ON "sales_quotation_entries"("company_id");
CREATE INDEX "sales_quotation_entries_branch_unit_id_idx"
    ON "sales_quotation_entries"("branch_unit_id");
CREATE INDEX "sales_quotation_entries_discount_maintenance_id_idx"
    ON "sales_quotation_entries"("discount_maintenance_id");

INSERT INTO "sales_quotation_entries" (
    "sales_quotation_id", "company_id", "branch_unit_id", "line_no", "item_id", "item_code", "barcode",
    "item_name", "item_category", "quantity", "uom", "item_price", "gross_amount", "discount_value_type",
    "discount_rate", "discount_amount", "gross_after_discount", "vatable", "vat_inclusive", "vat_type",
    "vat_amount", "ewt_amount", "net_of_vat_amount", "net_amount", "responsibility_center", "updated_at"
)
SELECT
    q."id", q."company_id", q."branch_unit_id", item.ordinality::INTEGER,
    NULLIF(item.value ->> 'itemId', ''), NULLIF(item.value ->> 'itemCode', ''), NULLIF(item.value ->> 'barcode', ''),
    COALESCE(item.value ->> 'itemName', item.value ->> 'description', ''), NULLIF(item.value ->> 'itemCategory', ''),
    COALESCE(NULLIF(item.value ->> 'quantity', '')::DECIMAL, 0), NULLIF(item.value ->> 'uom', ''),
    COALESCE(NULLIF(item.value ->> 'itemPrice', '')::DECIMAL, 0),
    COALESCE(NULLIF(item.value ->> 'grossAmount', '')::DECIMAL,
             COALESCE(NULLIF(item.value ->> 'quantity', '')::DECIMAL, 0) * COALESCE(NULLIF(item.value ->> 'itemPrice', '')::DECIMAL, 0)),
    CASE
        WHEN UPPER(COALESCE(item.value ->> 'discountValueType', '')) = 'FIXED' THEN 'FIXED'
        WHEN UPPER(COALESCE(item.value ->> 'discountValueType', '')) = 'PERCENTAGE' THEN 'PERCENTAGE'
        WHEN COALESCE(NULLIF(item.value ->> 'discountPercent', '')::DECIMAL, 0) > 0 THEN 'PERCENTAGE'
        WHEN COALESCE(NULLIF(item.value ->> 'discountAmount', '')::DECIMAL, 0) > 0 THEN 'FIXED'
        ELSE 'PERCENTAGE'
    END,
    COALESCE(NULLIF(item.value ->> 'discountPercent', '')::DECIMAL, 0),
    COALESCE(NULLIF(item.value ->> 'discountAmount', '')::DECIMAL, 0),
    COALESCE(NULLIF(item.value ->> 'grossAfterDiscount', '')::DECIMAL, 0),
    COALESCE(LOWER(item.value ->> 'vatable') = 'true', false),
    COALESCE(LOWER(item.value ->> 'vatInclusive') = 'true', false), NULLIF(item.value ->> 'vatType', ''),
    COALESCE(NULLIF(item.value ->> 'vatAmount', '')::DECIMAL, 0),
    COALESCE(NULLIF(item.value ->> 'ewtAmount', '')::DECIMAL, 0),
    COALESCE(NULLIF(item.value ->> 'netOfVatAmount', '')::DECIMAL, 0),
    COALESCE(NULLIF(item.value ->> 'netAmount', '')::DECIMAL, 0),
    NULLIF(item.value ->> 'responsibilityCenter', ''), CURRENT_TIMESTAMP
FROM "sales_quotations" AS q
CROSS JOIN LATERAL jsonb_array_elements(
    CASE WHEN jsonb_typeof(q."form_values" -> 'items') = 'array'
         THEN q."form_values" -> 'items' ELSE '[]'::jsonb END
) WITH ORDINALITY AS item(value, ordinality)
WHERE q."deleted_at" IS NULL;
