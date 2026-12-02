-- Fund closure links (decision 2026-12-01): when the current closure started, and the final count sheet that closed the fund.
-- The closure return receipts are linked through fund_id + fund_return_purpose = 'CLOSURE', and the write-offs through
-- their count sheet settlement link, so no other column is needed. Additive only.
ALTER TABLE "funds"
    ADD COLUMN "closure_initiated_at" TIMESTAMPTZ(3),
    ADD COLUMN "closure_count_sheet_id" BIGINT;

ALTER TABLE "funds"
    ADD CONSTRAINT "funds_closure_count_sheet_fkey"
    FOREIGN KEY ("closure_count_sheet_id") REFERENCES "pcf_rf_count_sheets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "funds_closure_count_sheet_id_idx" ON "funds"("closure_count_sheet_id");

-- A fund already being closed starts its closure window at its last change, so an older closure count cannot close it.
UPDATE "funds" SET "closure_initiated_at" = "updated_at" WHERE "status" = 'FOR_CLOSURE' AND "closure_initiated_at" IS NULL;
