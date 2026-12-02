-- Receipts saved as "Cash" stored no Payment Type (payment_id NULL). Link them to the company's Cash
-- Payment Type (classification CASH) so receipts no longer rely on a hard-coded "Cash".

-- Seed: a "Cash" Payment Type (CASH) for every company with receipts and no CASH Payment Type yet.
INSERT INTO "payment_types" ("company_id", "name", "description", "classification", "sort_order", "status", "created_at")
SELECT companies."company_id", 'Cash', 'Cash payment; paid through a Cash Voucher.', 'CASH', 5, 'ACTIVE', CURRENT_TIMESTAMP
FROM (
  SELECT "company_id" FROM "official_receipts"
  UNION SELECT "company_id" FROM "collection_receipts"
  UNION SELECT "company_id" FROM "acknowledgement_receipts"
  UNION SELECT "company_id" FROM "provisional_receipts"
) AS companies
WHERE NOT EXISTS (
  SELECT 1 FROM "payment_types" existing
  WHERE existing."company_id" = companies."company_id" AND existing."classification" = 'CASH' AND existing."deleted_at" IS NULL
)
ON CONFLICT ("company_id", "name") DO NOTHING;

-- Backfill: the company's default CASH Payment Type (active, lowest sort order).
CREATE TEMP TABLE "_company_cash_payment_type" AS
SELECT DISTINCT ON ("company_id") "company_id", "id"
FROM "payment_types"
WHERE "classification" = 'CASH' AND "deleted_at" IS NULL
ORDER BY "company_id", ("status" = 'ACTIVE') DESC, "sort_order" ASC, "id" ASC;

UPDATE "official_receipts" r SET "payment_id" = c."id"
FROM "_company_cash_payment_type" c WHERE r."company_id" = c."company_id" AND r."payment_id" IS NULL;

UPDATE "collection_receipts" r SET "payment_id" = c."id"
FROM "_company_cash_payment_type" c WHERE r."company_id" = c."company_id" AND r."payment_id" IS NULL;

UPDATE "acknowledgement_receipts" r SET "payment_id" = c."id"
FROM "_company_cash_payment_type" c WHERE r."company_id" = c."company_id" AND r."payment_id" IS NULL;

UPDATE "provisional_receipts" r SET "payment_id" = c."id"
FROM "_company_cash_payment_type" c WHERE r."company_id" = c."company_id" AND r."payment_id" IS NULL;

DROP TABLE "_company_cash_payment_type";
