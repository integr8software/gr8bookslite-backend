-- Keep legacy detail notes when Particulars has not been populated.
UPDATE "cash_advance_details"
SET "particulars" = "remarks"
WHERE NULLIF(BTRIM("particulars"), '') IS NULL
  AND "remarks" IS NOT NULL;

ALTER TABLE "cash_advance_details" DROP COLUMN "remarks";
