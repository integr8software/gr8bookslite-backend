-- Preserve existing single and combined purchase types as JSON arrays.
ALTER TABLE "purchase_order"
  ALTER COLUMN "purchase_type" TYPE JSONB
  USING CASE
    WHEN lower(trim("purchase_type")) = 'goods & services' THEN '["Goods", "Services"]'::jsonb
    WHEN trim("purchase_type") = '' THEN '[]'::jsonb
    ELSE to_jsonb(regexp_split_to_array("purchase_type", '\s*,\s*'))
  END,
  ALTER COLUMN "purchase_type" SET DEFAULT '[]'::jsonb,
  ADD COLUMN "vat_inclusive" BOOLEAN NOT NULL DEFAULT true;

UPDATE "purchase_order" po
SET "vat_inclusive" = entry."vat_inclusive"
FROM (SELECT DISTINCT ON ("purchase_order_id") "purchase_order_id", "vat_inclusive"
      FROM "purchase_order_entries" ORDER BY "purchase_order_id", "line_no") entry
WHERE po."id" = entry."purchase_order_id";
