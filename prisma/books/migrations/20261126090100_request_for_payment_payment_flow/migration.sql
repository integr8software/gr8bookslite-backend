-- Request for Payment -> Cash Voucher / Disbursement Voucher payment flow.
-- * RFP header: allow_partial_payments flag and a foreign key to its Payment Type.
-- * CV/DV header: payment_type_id (payment_method stays as the name snapshot) and request_for_payment_id.
-- * CV/DV source allocations: request_for_payment_detail_id, so RFP balances are computed like APV balances.
-- * Every company gets a "Cash" Payment Type classified CASH; existing "Cash" rows are relinked to it.

-- AlterTable
ALTER TABLE "requests_for_payment" ADD COLUMN "allow_partial_payments" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "cash_vouchers" ALTER COLUMN "payment_method" DROP DEFAULT,
ADD COLUMN "payment_type_id" BIGINT,
ADD COLUMN "request_for_payment_id" BIGINT;

-- AlterTable
ALTER TABLE "disbursement_vouchers" ADD COLUMN "payment_type_id" BIGINT,
ADD COLUMN "request_for_payment_id" BIGINT;

-- AlterTable
ALTER TABLE "cash_voucher_source_allocations" ADD COLUMN "request_for_payment_detail_id" BIGINT;

-- AlterTable
ALTER TABLE "disbursement_voucher_source_allocations" ADD COLUMN "request_for_payment_detail_id" BIGINT;

-- Seed: a "Cash" Payment Type (CASH) for every company that has Books data and no type with that name.
INSERT INTO "payment_types" ("company_id", "name", "description", "classification", "sort_order", "status", "created_at")
SELECT companies."company_id", 'Cash', 'Cash payment; paid through a Cash Voucher.', 'CASH', 5, 'ACTIVE', CURRENT_TIMESTAMP
FROM (
  SELECT "company_id" FROM "payment_types"
  UNION SELECT "company_id" FROM "requests_for_payment"
  UNION SELECT "company_id" FROM "cash_vouchers"
  UNION SELECT "company_id" FROM "disbursement_vouchers"
) AS companies
WHERE NOT EXISTS (
  SELECT 1 FROM "payment_types" existing
  WHERE existing."company_id" = companies."company_id" AND lower(existing."name") = 'cash'
)
ON CONFLICT ("company_id", "name") DO NOTHING;

-- Drop RFP payment type ids that no longer point at a Payment Type of the same company (no FK existed).
UPDATE "requests_for_payment" rfp
SET "payment_type_id" = NULL
WHERE rfp."payment_type_id" IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM "payment_types" pt WHERE pt."id" = rfp."payment_type_id" AND pt."company_id" = rfp."company_id"
  );

-- Relink RFPs saved with the old built-in "Cash" option (no Payment Type id) to the company's CASH type.
UPDATE "requests_for_payment" rfp
SET "payment_type_id" = cash."id", "payment_type_name_snapshot" = cash."name"
FROM (
  SELECT DISTINCT ON ("company_id") "id", "company_id", "name"
  FROM "payment_types"
  WHERE "classification" = 'CASH' AND "deleted_at" IS NULL
  ORDER BY "company_id", (lower("name") = 'cash') DESC, "sort_order", "id"
) AS cash
WHERE rfp."company_id" = cash."company_id"
  AND rfp."payment_type_id" IS NULL
  AND lower(trim(rfp."payment_type_name_snapshot")) = 'cash';

-- Cash Vouchers are always cash: link each to its company's CASH type.
UPDATE "cash_vouchers" cv
SET "payment_type_id" = cash."id"
FROM (
  SELECT DISTINCT ON ("company_id") "id", "company_id"
  FROM "payment_types"
  WHERE "classification" = 'CASH' AND "deleted_at" IS NULL
  ORDER BY "company_id", (lower("name") = 'cash') DESC, "sort_order", "id"
) AS cash
WHERE cv."company_id" = cash."company_id";

-- Disbursement Vouchers: link by payment method name only when exactly one Payment Type matches.
UPDATE "disbursement_vouchers" dv
SET "payment_type_id" = matched."id"
FROM (
  SELECT dv_inner."id" AS "voucher_id", min(pt."id") AS "id"
  FROM "disbursement_vouchers" dv_inner
  JOIN "payment_types" pt
    ON pt."company_id" = dv_inner."company_id"
   AND pt."deleted_at" IS NULL
   AND lower(pt."name") = lower(trim(dv_inner."payment_method"))
  GROUP BY dv_inner."id"
  HAVING count(*) = 1
) AS matched
WHERE dv."id" = matched."voucher_id";

-- CreateIndex
CREATE INDEX "requests_for_payment_payment_type_id_idx" ON "requests_for_payment"("payment_type_id");

-- CreateIndex
CREATE INDEX "cash_vouchers_rfp_idx" ON "cash_vouchers"("request_for_payment_id");

-- CreateIndex
CREATE INDEX "cash_vouchers_payment_type_idx" ON "cash_vouchers"("payment_type_id");

-- CreateIndex
CREATE INDEX "disbursement_vouchers_rfp_idx" ON "disbursement_vouchers"("request_for_payment_id");

-- CreateIndex
CREATE INDEX "disbursement_vouchers_payment_type_idx" ON "disbursement_vouchers"("payment_type_id");

-- CreateIndex
CREATE UNIQUE INDEX "cash_voucher_source_allocations_detail_rfp_key" ON "cash_voucher_source_allocations"("cash_voucher_detail_id", "request_for_payment_detail_id");

-- CreateIndex
CREATE INDEX "cash_voucher_source_allocations_rfp_detail_idx" ON "cash_voucher_source_allocations"("request_for_payment_detail_id");

-- CreateIndex
CREATE UNIQUE INDEX "disbursement_voucher_source_allocations_detail_rfp_key" ON "disbursement_voucher_source_allocations"("disbursement_voucher_detail_id", "request_for_payment_detail_id");

-- CreateIndex
CREATE INDEX "disbursement_voucher_source_allocations_rfp_detail_idx" ON "disbursement_voucher_source_allocations"("request_for_payment_detail_id");

-- AddForeignKey
ALTER TABLE "requests_for_payment" ADD CONSTRAINT "requests_for_payment_payment_type_fkey" FOREIGN KEY ("payment_type_id") REFERENCES "payment_types"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_vouchers" ADD CONSTRAINT "cash_vouchers_rfp_fkey" FOREIGN KEY ("request_for_payment_id") REFERENCES "requests_for_payment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_vouchers" ADD CONSTRAINT "cash_vouchers_payment_type_fkey" FOREIGN KEY ("payment_type_id") REFERENCES "payment_types"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disbursement_vouchers" ADD CONSTRAINT "disbursement_vouchers_rfp_fkey" FOREIGN KEY ("request_for_payment_id") REFERENCES "requests_for_payment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disbursement_vouchers" ADD CONSTRAINT "disbursement_vouchers_payment_type_fkey" FOREIGN KEY ("payment_type_id") REFERENCES "payment_types"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_voucher_source_allocations" ADD CONSTRAINT "cash_voucher_source_allocations_rfp_detail_fkey" FOREIGN KEY ("request_for_payment_detail_id") REFERENCES "request_for_payment_details"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disbursement_voucher_source_allocations" ADD CONSTRAINT "disbursement_voucher_source_allocations_rfp_detail_fkey" FOREIGN KEY ("request_for_payment_detail_id") REFERENCES "request_for_payment_details"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
