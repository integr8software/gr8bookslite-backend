BEGIN;

CREATE TABLE "advances_to_suppliers_details" (
  "id" BIGSERIAL PRIMARY KEY,
  "advance_to_supplier_id" BIGINT NOT NULL,
  "company_id" INTEGER NOT NULL,
  "branch_unit_id" INTEGER,
  "line_number" INTEGER NOT NULL,
  "po_reference" VARCHAR(120) NOT NULL,
  "total_po_amount" DECIMAL(18,2) NOT NULL,
  "advance_payment_type" "AdvanceToSupplierPaymentType" NOT NULL,
  "advance_payment_percentage" DECIMAL(9,4) NOT NULL,
  "amount" DECIMAL(18,2) NOT NULL,
  "remarks" VARCHAR(500),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "advances_to_suppliers_details_advance_to_supplier_id_fkey"
    FOREIGN KEY ("advance_to_supplier_id") REFERENCES "advances_to_suppliers"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "advances_to_suppliers_details_company_id_fkey"
    FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "advances_to_suppliers_details_branch_unit_id_fkey"
    FOREIGN KEY ("branch_unit_id") REFERENCES "company_units"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "advances_to_suppliers_details_advance_line_key"
  ON "advances_to_suppliers_details"("advance_to_supplier_id", "line_number");
CREATE INDEX "advances_to_suppliers_details_company_idx" ON "advances_to_suppliers_details"("company_id");
CREATE INDEX "advances_to_suppliers_details_branch_idx" ON "advances_to_suppliers_details"("branch_unit_id");

INSERT INTO "advances_to_suppliers_details" (
  "advance_to_supplier_id", "company_id", "branch_unit_id", "line_number",
  "po_reference", "total_po_amount", "advance_payment_type", "advance_payment_percentage",
  "amount", "remarks", "created_at", "updated_at"
)
SELECT id, company_id, branch_unit_id, 1,
  po_reference, total_po_amount, advance_payment_type, advance_payment_percentage,
  amount, remarks, created_at, updated_at
FROM "advances_to_suppliers";

COMMIT;
