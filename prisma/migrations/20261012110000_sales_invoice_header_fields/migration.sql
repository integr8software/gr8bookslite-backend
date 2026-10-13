ALTER TABLE "sales_invoices"
  ADD COLUMN "party_id" BIGINT,
  ADD COLUMN "party_address_id" BIGINT,
  ADD COLUMN "contact_person_snapshot" VARCHAR(255),
  ADD COLUMN "contact_no_snapshot" VARCHAR(40),
  ADD COLUMN "address_snapshot" VARCHAR(500),
  ADD COLUMN "project_id" BIGINT,
  ADD COLUMN "term_id" BIGINT,
  ADD COLUMN "responsibility_center_id" BIGINT,
  ADD COLUMN "currency_code" VARCHAR(10) NOT NULL DEFAULT 'PHP',
  ADD COLUMN "exchange_rate" DECIMAL(18,6) NOT NULL DEFAULT 1.00,
  ADD COLUMN "sales_personnel" VARCHAR(255),
  ADD COLUMN "remarks" VARCHAR(500);

UPDATE "sales_invoices"
SET "contact_person_snapshot" = NULLIF("form_values" ->> 'contactPerson', ''),
    "contact_no_snapshot" = NULLIF("form_values" ->> 'contactNo', ''),
    "address_snapshot" = NULLIF("form_values" ->> 'address', ''),
    "currency_code" = COALESCE(NULLIF("form_values" ->> 'currency', ''), 'PHP'),
    "exchange_rate" = CASE
      WHEN "form_values" ->> 'exchangeRate' ~ '^[0-9]+([.][0-9]+)?$' THEN ("form_values" ->> 'exchangeRate')::DECIMAL(18,6)
      ELSE 1.00
    END,
    "sales_personnel" = NULLIF("form_values" ->> 'salesPersonnel', ''),
    "remarks" = NULLIF("form_values" ->> 'remarks', '');

UPDATE "sales_invoices" AS si
SET "party_id" = p."id"
FROM "parties" AS p
WHERE p."company_id" = si."company_id"
  AND p."party_code_no" = COALESCE(NULLIF(si."form_values" ->> 'vceCode', ''), NULLIF(si."form_values" ->> 'billToCode', ''));

UPDATE "sales_invoices" AS si
SET "party_address_id" = (
  SELECT pa."id"
  FROM "party_addresses" AS pa
  WHERE pa."party_id" = si."party_id"
    AND LOWER(TRIM(CONCAT_WS(', ',
      NULLIF(TRIM(pa."address_line_1"), ''),
      NULLIF(TRIM(pa."address_line_2"), ''),
      NULLIF(TRIM(pa."barangay"), ''),
      NULLIF(TRIM(pa."city_municipality"), ''),
      NULLIF(TRIM(pa."province"), ''),
      NULLIF(TRIM(pa."region"), '')
    ))) = LOWER(TRIM(si."address_snapshot"))
  ORDER BY pa."is_billing" DESC, pa."is_default" DESC, pa."id"
  LIMIT 1
)
WHERE si."party_id" IS NOT NULL AND si."address_snapshot" IS NOT NULL;

UPDATE "sales_invoices" AS si
SET "project_id" = COALESCE(
  (SELECT pm."id" FROM "project_maintenance" AS pm WHERE pm."company_id" = si."company_id" AND pm."project_code" = NULLIF(si."form_values" ->> 'projectRef', '') LIMIT 1),
  (SELECT pm."id" FROM "project_maintenance" AS pm WHERE pm."company_id" = si."company_id" AND pm."project_name" = NULLIF(si."form_values" ->> 'projectName', '') LIMIT 1)
)
WHERE NULLIF(si."form_values" ->> 'projectRef', '') IS NOT NULL OR NULLIF(si."form_values" ->> 'projectName', '') IS NOT NULL;

UPDATE "sales_invoices" AS si
SET "term_id" = (
  SELECT t."id" FROM "terms" AS t
  WHERE t."company_id" = si."company_id" AND t."name" = si."form_values" ->> 'terms'
  ORDER BY t."id" LIMIT 1
)
WHERE NULLIF(si."form_values" ->> 'terms', '') IS NOT NULL;

UPDATE "sales_invoices" AS si
SET "responsibility_center_id" = COALESCE(
  (SELECT rc."id" FROM "responsibility_centers" AS rc WHERE rc."company_id" = si."company_id" AND rc."code" = si."form_values" ->> 'resCenter' LIMIT 1),
  (SELECT rc."id" FROM "responsibility_centers" AS rc WHERE rc."company_id" = si."company_id" AND rc."name" = si."form_values" ->> 'resCenter' LIMIT 1)
)
WHERE NULLIF(si."form_values" ->> 'resCenter', '') IS NOT NULL;

CREATE TABLE "sales_invoice_delivery_receipts" (
  "sales_invoice_id" BIGINT NOT NULL,
  "delivery_receipt_id" BIGINT NOT NULL,
  CONSTRAINT "sales_invoice_delivery_receipts_pkey" PRIMARY KEY ("sales_invoice_id", "delivery_receipt_id")
);

INSERT INTO "sales_invoice_delivery_receipts" ("sales_invoice_id", "delivery_receipt_id")
SELECT DISTINCT si."id", dr."id"
FROM "sales_invoices" AS si
CROSS JOIN LATERAL regexp_split_to_table(COALESCE(si."form_values" ->> 'drNo', ''), '[,;\r\n]+') AS dr_number("transaction_no")
JOIN "delivery_receipts" AS dr
  ON dr."company_id" = si."company_id"
  AND dr."branch_unit_id" = si."branch_unit_id"
  AND dr."transaction_no" = TRIM(dr_number."transaction_no")
  AND dr."deleted_at" IS NULL
WHERE TRIM(dr_number."transaction_no") <> ''
ON CONFLICT DO NOTHING;

CREATE INDEX "sales_invoices_party_id_idx" ON "sales_invoices"("party_id");
CREATE INDEX "sales_invoices_party_address_id_idx" ON "sales_invoices"("party_address_id");
CREATE INDEX "sales_invoices_project_id_idx" ON "sales_invoices"("project_id");
CREATE INDEX "sales_invoices_term_id_idx" ON "sales_invoices"("term_id");
CREATE INDEX "sales_invoices_responsibility_center_id_idx" ON "sales_invoices"("responsibility_center_id");
CREATE INDEX "sales_invoice_delivery_receipts_delivery_receipt_id_idx" ON "sales_invoice_delivery_receipts"("delivery_receipt_id");

ALTER TABLE "sales_invoices"
  ADD CONSTRAINT "sales_invoices_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "sales_invoices_party_address_id_fkey" FOREIGN KEY ("party_address_id") REFERENCES "party_addresses"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "sales_invoices_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project_maintenance"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "sales_invoices_term_id_fkey" FOREIGN KEY ("term_id") REFERENCES "terms"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "sales_invoices_responsibility_center_id_fkey" FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "sales_invoice_delivery_receipts"
  ADD CONSTRAINT "sales_invoice_delivery_receipts_sales_invoice_id_fkey" FOREIGN KEY ("sales_invoice_id") REFERENCES "sales_invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "sales_invoice_delivery_receipts_delivery_receipt_id_fkey" FOREIGN KEY ("delivery_receipt_id") REFERENCES "delivery_receipts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
