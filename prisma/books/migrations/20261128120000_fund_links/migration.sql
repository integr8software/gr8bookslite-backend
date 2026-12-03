-- Fund links (decision 2026-11-28). Additive only: every new column is nullable or defaulted, no existing data
-- is removed. Legacy rows keep fund_id NULL; a fund is never inferred from the custodian.

-- CreateEnum
CREATE TYPE "FundSourcePurpose" AS ENUM ('ESTABLISHMENT', 'INCREASE');

-- CreateEnum
CREATE TYPE "PcfRfCountResult" AS ENUM ('BALANCED', 'SHORTAGE', 'OVERAGE');

-- PCV and RF: the fund they are paid from, fund and custodian snapshots, the Release Cash event and system close.
ALTER TABLE "petty_cash_vouchers"
    ADD COLUMN "fund_id" BIGINT,
    ADD COLUMN "fund_code_snapshot" VARCHAR(80),
    ADD COLUMN "fund_name_snapshot" VARCHAR(150),
    ADD COLUMN "custodian_party_id" BIGINT,
    ADD COLUMN "custodian_code_snapshot" VARCHAR(80),
    ADD COLUMN "custodian_name_snapshot" VARCHAR(255),
    ADD COLUMN "released_at" TIMESTAMP(3),
    ADD COLUMN "released_by_user_id" INTEGER,
    ADD COLUMN "closed_at" TIMESTAMP(3);

ALTER TABLE "revolving_funds"
    ADD COLUMN "fund_id" BIGINT,
    ADD COLUMN "fund_code_snapshot" VARCHAR(80),
    ADD COLUMN "fund_name_snapshot" VARCHAR(150),
    ADD COLUMN "custodian_party_id" BIGINT,
    ADD COLUMN "custodian_code_snapshot" VARCHAR(80),
    ADD COLUMN "custodian_name_snapshot" VARCHAR(255),
    ADD COLUMN "released_at" TIMESTAMP(3),
    ADD COLUMN "released_by_user_id" INTEGER,
    ADD COLUMN "closed_at" TIMESTAMP(3);

-- PCR and RFR: the fund they replenish and system close.
ALTER TABLE "petty_cash_replenishments"
    ADD COLUMN "fund_id" BIGINT,
    ADD COLUMN "fund_code_snapshot" VARCHAR(80),
    ADD COLUMN "fund_name_snapshot" VARCHAR(150),
    ADD COLUMN "closed_at" TIMESTAMP(3);

ALTER TABLE "revolving_fund_replenishments"
    ADD COLUMN "fund_id" BIGINT,
    ADD COLUMN "fund_code_snapshot" VARCHAR(80),
    ADD COLUMN "fund_name_snapshot" VARCHAR(150),
    ADD COLUMN "closed_at" TIMESTAMP(3);

-- CV and DV: Copy From Fund (establishment or increase). Fund and purpose are always set together.
ALTER TABLE "cash_vouchers"
    ADD COLUMN "fund_id" BIGINT,
    ADD COLUMN "fund_source_purpose" "FundSourcePurpose",
    ADD CONSTRAINT "cash_vouchers_fund_source_purpose_check" CHECK (("fund_id" IS NULL) = ("fund_source_purpose" IS NULL));

ALTER TABLE "disbursement_vouchers"
    ADD COLUMN "fund_id" BIGINT,
    ADD COLUMN "fund_source_purpose" "FundSourcePurpose",
    ADD CONSTRAINT "disbursement_vouchers_fund_source_purpose_check" CHECK (("fund_id" IS NULL) = ("fund_source_purpose" IS NULL));

-- Count Sheet: the counted fund, count cutoff and the imprest reconciliation result.
ALTER TABLE "pcf_rf_count_sheets"
    ADD COLUMN "fund_id" BIGINT,
    ADD COLUMN "fund_code_snapshot" VARCHAR(80),
    ADD COLUMN "fund_name_snapshot" VARCHAR(150),
    ADD COLUMN "currency_code" VARCHAR(10),
    ADD COLUMN "counted_at" TIMESTAMPTZ(6),
    ADD COLUMN "total_eligible_items" DECIMAL(18,2) NOT NULL DEFAULT 0,
    ADD COLUMN "total_fund_accounted_for" DECIMAL(18,2) NOT NULL DEFAULT 0,
    ADD COLUMN "count_result" "PcfRfCountResult";

ALTER TABLE "pcf_rf_count_sheet_checks"
    ADD COLUMN "is_on_hand" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "check_status_snapshot" VARCHAR(20);

-- CreateIndex
CREATE INDEX "petty_cash_vouchers_fund_status_idx" ON "petty_cash_vouchers"("fund_id", "status");
CREATE INDEX "revolving_funds_fund_status_idx" ON "revolving_funds"("fund_id", "status");

-- AddForeignKey
ALTER TABLE "petty_cash_vouchers" ADD CONSTRAINT "petty_cash_vouchers_fund_fkey" FOREIGN KEY ("fund_id") REFERENCES "funds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "petty_cash_vouchers" ADD CONSTRAINT "petty_cash_vouchers_custodian_party_fkey" FOREIGN KEY ("custodian_party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "revolving_funds" ADD CONSTRAINT "revolving_funds_fund_fkey" FOREIGN KEY ("fund_id") REFERENCES "funds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "revolving_funds" ADD CONSTRAINT "revolving_funds_custodian_party_fkey" FOREIGN KEY ("custodian_party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "petty_cash_replenishments" ADD CONSTRAINT "petty_cash_replenishments_fund_fkey" FOREIGN KEY ("fund_id") REFERENCES "funds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "revolving_fund_replenishments" ADD CONSTRAINT "revolving_fund_replenishments_fund_fkey" FOREIGN KEY ("fund_id") REFERENCES "funds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cash_vouchers" ADD CONSTRAINT "cash_vouchers_fund_fkey" FOREIGN KEY ("fund_id") REFERENCES "funds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "disbursement_vouchers" ADD CONSTRAINT "disbursement_vouchers_fund_fkey" FOREIGN KEY ("fund_id") REFERENCES "funds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pcf_rf_count_sheets" ADD CONSTRAINT "pcf_rf_count_sheets_fund_fkey" FOREIGN KEY ("fund_id") REFERENCES "funds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Fund balance snapshot (decision 2026-11-28): a cache of the balance derived from fund documents, refreshed
-- inside every cash-moving transaction so the fund list does not recompute every fund. Zero is correct here:
-- fund documents link to funds only through columns created in this migration.
ALTER TABLE "funds"
    ADD COLUMN "authorized_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    ADD COLUMN "expected_cash_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    ADD COLUMN "reserved_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    ADD COLUMN "available_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    ADD COLUMN "outstanding_paid_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    ADD COLUMN "pending_replenishment_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    ADD COLUMN "balance_refreshed_at" TIMESTAMPTZ(3);

-- Check release and clearing keep the time (decision 2026-11-28): a check released at 2:00 PM must not count
-- for a 10:00 AM count the same day. Existing dates become midnight Manila time.
ALTER TABLE "disbursement_voucher_check_releases"
    ALTER COLUMN "released_at" TYPE TIMESTAMPTZ(3) USING ("released_at"::timestamp AT TIME ZONE 'Asia/Manila'),
    ALTER COLUMN "cleared_at" TYPE TIMESTAMPTZ(3) USING ("cleared_at"::timestamp AT TIME ZONE 'Asia/Manila');

-- Backfill: approved vouchers already counted as spent, so their approval time becomes the release time.
UPDATE "petty_cash_vouchers" SET "released_at" = "approved_at", "released_by_user_id" = "approved_by_user_id"
    WHERE "status" IN ('APPROVED', 'CLOSED') AND "approved_at" IS NOT NULL AND "released_at" IS NULL;
UPDATE "revolving_funds" SET "released_at" = "approved_at", "released_by_user_id" = "approved_by_user_id"
    WHERE "status" IN ('APPROVED', 'CLOSED') AND "approved_at" IS NOT NULL AND "released_at" IS NULL;
