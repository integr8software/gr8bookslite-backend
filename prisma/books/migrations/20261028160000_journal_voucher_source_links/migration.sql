ALTER TABLE "journal_vouchers"
  ADD COLUMN "cv_id" BIGINT,
  ADD COLUMN "dv_id" BIGINT;

UPDATE "journal_vouchers" AS j
SET "cv_id" = cv.id
FROM "cash_vouchers" AS cv
WHERE cv.company_id = j.company_id
  AND cv.branch_unit_id = j.branch_unit_id
  AND EXISTS (
    SELECT 1 FROM jsonb_array_elements(j.source_details) AS detail
    WHERE detail->>'source' = 'CV' AND detail->>'voucherNo' = cv.transaction_no
  );

UPDATE "journal_vouchers" AS j
SET "dv_id" = dv.id
FROM "disbursement_vouchers" AS dv
WHERE dv.company_id = j.company_id
  AND dv.branch_unit_id = j.branch_unit_id
  AND EXISTS (
    SELECT 1 FROM jsonb_array_elements(j.source_details) AS detail
    WHERE detail->>'source' = 'DV' AND detail->>'voucherNo' = dv.transaction_no
  );

CREATE INDEX "journal_vouchers_cv_id_idx" ON "journal_vouchers" ("cv_id");
CREATE INDEX "journal_vouchers_dv_id_idx" ON "journal_vouchers" ("dv_id");

ALTER TABLE "journal_vouchers"
  ADD CONSTRAINT "journal_vouchers_cv_id_fkey" FOREIGN KEY ("cv_id") REFERENCES "cash_vouchers"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "journal_vouchers_dv_id_fkey" FOREIGN KEY ("dv_id") REFERENCES "disbursement_vouchers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
