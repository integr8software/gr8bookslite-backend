CREATE TABLE "cash_advance_types" (
  "id" BIGSERIAL PRIMARY KEY,
  "company_id" INTEGER NOT NULL,
  "name" VARCHAR(150) NOT NULL,
  "description" VARCHAR(500),
  "liquidation_required" BOOLEAN NOT NULL DEFAULT TRUE,
  "due_date_basis" VARCHAR(30) NOT NULL DEFAULT 'CASH_RELEASE',
  "term" INTEGER,
  "term_unit" VARCHAR(10),
  "limit" DECIMAL(18, 2),
  "status" VARCHAR(10) NOT NULL DEFAULT 'ACTIVE',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX "cash_advance_types_company_id_name_key" ON "cash_advance_types"("company_id", "name");
CREATE INDEX "cash_advance_types_company_id_status_idx" ON "cash_advance_types"("company_id", "status");
ALTER TABLE "cash_advances" ADD COLUMN "cash_advance_type_id" BIGINT;
ALTER TABLE "cash_advances" ADD COLUMN "cash_advance_type_snapshot" JSONB;
ALTER TABLE "cash_advances" ADD COLUMN "expected_event_date" DATE;
ALTER TABLE "cash_advances" ADD COLUMN "actual_event_date" DATE;
CREATE INDEX "cash_advances_cash_advance_type_id_idx" ON "cash_advances"("cash_advance_type_id");
ALTER TABLE "cash_advances" ADD CONSTRAINT "cash_advances_cash_advance_type_id_fkey" FOREIGN KEY ("cash_advance_type_id") REFERENCES "cash_advance_types"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "parties" DROP COLUMN "liquidation_term_id";
