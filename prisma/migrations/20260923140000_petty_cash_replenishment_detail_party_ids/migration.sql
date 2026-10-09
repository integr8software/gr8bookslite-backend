ALTER TABLE "petty_cash_replenishment_details"
  DROP CONSTRAINT IF EXISTS "petty_cash_replenishment_details_party_id_fkey";
DROP INDEX IF EXISTS "petty_cash_replenishment_details_party_id_idx";

ALTER TABLE "petty_cash_replenishment_details"
  RENAME COLUMN "party_id" TO "supplier_party_id";
ALTER TABLE "petty_cash_replenishment_details"
  ADD COLUMN "custodian_party_id" BIGINT;
ALTER TABLE "petty_cash_replenishment_details"
  RENAME COLUMN "disburse_amount" TO "net_payable_amount";

UPDATE "petty_cash_replenishment_details" AS detail
SET "custodian_party_id" = party."id"
FROM "parties" AS party
WHERE detail."company_id" = party."company_id"
  AND detail."custodian_code_snapshot" = party."party_code_no"
  AND party."deleted_at" IS NULL;

UPDATE "petty_cash_replenishment_details" AS detail
SET "supplier_party_id" = party."id"
FROM "parties" AS party
WHERE detail."supplier_party_id" IS NULL
  AND detail."company_id" = party."company_id"
  AND detail."supplier_code_snapshot" = party."party_code_no"
  AND party."deleted_at" IS NULL;

UPDATE "petty_cash_replenishment_details"
SET "particulars" = "remarks"
WHERE ("particulars" IS NULL OR "particulars" = '')
  AND "remarks" IS NOT NULL;
ALTER TABLE "petty_cash_replenishment_details" DROP COLUMN "remarks";

CREATE INDEX "petty_cash_replenishment_details_custodian_party_id_idx"
  ON "petty_cash_replenishment_details"("custodian_party_id");
CREATE INDEX "petty_cash_replenishment_details_supplier_party_id_idx"
  ON "petty_cash_replenishment_details"("supplier_party_id");
ALTER TABLE "petty_cash_replenishment_details"
  ADD CONSTRAINT "petty_cash_replenishment_details_custodian_party_id_fkey"
  FOREIGN KEY ("custodian_party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "petty_cash_replenishment_details"
  ADD CONSTRAINT "petty_cash_replenishment_details_supplier_party_id_fkey"
  FOREIGN KEY ("supplier_party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;
