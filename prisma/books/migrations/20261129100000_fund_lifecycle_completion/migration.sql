-- Fund lifecycle completion (decision 2026-11-28, round 2): fund return, count sheet settlement, custodian turnover
-- and closure. Additive only: every new column is nullable or defaulted, no existing data is removed.

-- AlterEnum: closing state. Not used elsewhere in this migration (a new enum value cannot be used in the same transaction).
ALTER TYPE "FundStatus" ADD VALUE 'FOR_CLOSURE' BEFORE 'CLOSED';

-- CreateEnum
CREATE TYPE "FundReturnPurpose" AS ENUM ('DECREASE', 'CLOSURE');

-- CreateEnum
CREATE TYPE "PcfRfCountPurpose" AS ENUM ('REGULAR', 'SURPRISE', 'TURNOVER', 'CLOSURE');

-- Fund closing time.
ALTER TABLE "funds" ADD COLUMN "closed_at" TIMESTAMPTZ(3);

-- OR / CR / AR: fund return (Copy From Fund) or count sheet settlement. A receipt is one or the other, never both.
ALTER TABLE "official_receipts"
    ADD COLUMN "fund_id" BIGINT,
    ADD COLUMN "fund_return_purpose" "FundReturnPurpose",
    ADD COLUMN "pcf_rf_count_sheet_id" BIGINT,
    ADD CONSTRAINT "official_receipts_fund_return_purpose_check" CHECK (("fund_id" IS NULL) = ("fund_return_purpose" IS NULL)),
    ADD CONSTRAINT "official_receipts_fund_source_check" CHECK (num_nonnulls("fund_id", "pcf_rf_count_sheet_id") <= 1);

ALTER TABLE "collection_receipts"
    ADD COLUMN "fund_id" BIGINT,
    ADD COLUMN "fund_return_purpose" "FundReturnPurpose",
    ADD COLUMN "pcf_rf_count_sheet_id" BIGINT,
    ADD CONSTRAINT "collection_receipts_fund_return_purpose_check" CHECK (("fund_id" IS NULL) = ("fund_return_purpose" IS NULL)),
    ADD CONSTRAINT "collection_receipts_fund_source_check" CHECK (num_nonnulls("fund_id", "pcf_rf_count_sheet_id") <= 1);

ALTER TABLE "acknowledgement_receipts"
    ADD COLUMN "fund_id" BIGINT,
    ADD COLUMN "fund_return_purpose" "FundReturnPurpose",
    ADD COLUMN "pcf_rf_count_sheet_id" BIGINT,
    ADD CONSTRAINT "acknowledgement_receipts_fund_return_purpose_check" CHECK (("fund_id" IS NULL) = ("fund_return_purpose" IS NULL)),
    ADD CONSTRAINT "acknowledgement_receipts_fund_source_check" CHECK (num_nonnulls("fund_id", "pcf_rf_count_sheet_id") <= 1);

-- JV: count sheet settlement.
ALTER TABLE "journal_vouchers" ADD COLUMN "pcf_rf_count_sheet_id" BIGINT;

-- Count Sheet: why the count was made and, for a turnover, who takes over.
ALTER TABLE "pcf_rf_count_sheets"
    ADD COLUMN "count_purpose" "PcfRfCountPurpose" NOT NULL DEFAULT 'REGULAR',
    ADD COLUMN "incoming_custodian_party_id" BIGINT,
    ADD CONSTRAINT "pcf_rf_count_sheets_incoming_custodian_check" CHECK (("count_purpose" = 'TURNOVER') = ("incoming_custodian_party_id" IS NOT NULL));

-- CreateTable: custodian accountability periods.
CREATE TABLE "fund_custodian_assignments" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "fund_id" BIGINT NOT NULL,
    "custodian_party_id" BIGINT NOT NULL,
    "custodian_code_snapshot" VARCHAR(80) NOT NULL,
    "custodian_name_snapshot" VARCHAR(255) NOT NULL,
    "effective_from" TIMESTAMPTZ(3) NOT NULL,
    "effective_to" TIMESTAMPTZ(3),
    "turnover_count_sheet_id" BIGINT,
    "created_by_user_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fund_custodian_assignments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "fund_custodian_assignments_period_check" CHECK ("effective_to" IS NULL OR "effective_to" >= "effective_from")
);

-- CreateIndex
CREATE INDEX "official_receipts_fund_id_idx" ON "official_receipts"("fund_id");
CREATE INDEX "official_receipts_pcf_rf_count_sheet_id_idx" ON "official_receipts"("pcf_rf_count_sheet_id");
CREATE INDEX "collection_receipts_fund_id_idx" ON "collection_receipts"("fund_id");
CREATE INDEX "collection_receipts_pcf_rf_count_sheet_id_idx" ON "collection_receipts"("pcf_rf_count_sheet_id");
CREATE INDEX "acknowledgement_receipts_fund_id_idx" ON "acknowledgement_receipts"("fund_id");
CREATE INDEX "acknowledgement_receipts_pcf_rf_count_sheet_id_idx" ON "acknowledgement_receipts"("pcf_rf_count_sheet_id");
CREATE INDEX "journal_vouchers_pcf_rf_count_sheet_id_idx" ON "journal_vouchers"("pcf_rf_count_sheet_id");
CREATE INDEX "fund_custodian_assignments_fund_from_idx" ON "fund_custodian_assignments"("fund_id", "effective_from");
CREATE INDEX "fund_custodian_assignments_custodian_party_id_idx" ON "fund_custodian_assignments"("custodian_party_id");
-- Exactly one accountable custodian per fund at any time (not expressible in the Prisma schema).
CREATE UNIQUE INDEX "fund_custodian_assignments_open_key" ON "fund_custodian_assignments"("fund_id") WHERE "effective_to" IS NULL;

-- AddForeignKey
ALTER TABLE "official_receipts" ADD CONSTRAINT "official_receipts_fund_fkey" FOREIGN KEY ("fund_id") REFERENCES "funds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "official_receipts" ADD CONSTRAINT "official_receipts_pcf_rf_count_sheet_fkey" FOREIGN KEY ("pcf_rf_count_sheet_id") REFERENCES "pcf_rf_count_sheets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "collection_receipts" ADD CONSTRAINT "collection_receipts_fund_fkey" FOREIGN KEY ("fund_id") REFERENCES "funds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "collection_receipts" ADD CONSTRAINT "collection_receipts_pcf_rf_count_sheet_fkey" FOREIGN KEY ("pcf_rf_count_sheet_id") REFERENCES "pcf_rf_count_sheets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "acknowledgement_receipts" ADD CONSTRAINT "acknowledgement_receipts_fund_fkey" FOREIGN KEY ("fund_id") REFERENCES "funds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "acknowledgement_receipts" ADD CONSTRAINT "acknowledgement_receipts_pcf_rf_count_sheet_fkey" FOREIGN KEY ("pcf_rf_count_sheet_id") REFERENCES "pcf_rf_count_sheets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "journal_vouchers" ADD CONSTRAINT "journal_vouchers_pcf_rf_count_sheet_fkey" FOREIGN KEY ("pcf_rf_count_sheet_id") REFERENCES "pcf_rf_count_sheets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pcf_rf_count_sheets" ADD CONSTRAINT "pcf_rf_count_sheets_incoming_custodian_party_fkey" FOREIGN KEY ("incoming_custodian_party_id") REFERENCES "parties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fund_custodian_assignments" ADD CONSTRAINT "fund_custodian_assignments_fund_id_fkey" FOREIGN KEY ("fund_id") REFERENCES "funds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fund_custodian_assignments" ADD CONSTRAINT "fund_custodian_assignments_custodian_party_id_fkey" FOREIGN KEY ("custodian_party_id") REFERENCES "parties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fund_custodian_assignments" ADD CONSTRAINT "fund_custodian_assignments_turnover_count_sheet_id_fkey" FOREIGN KEY ("turnover_count_sheet_id") REFERENCES "pcf_rf_count_sheets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Backfill: the current custodian of every existing fund becomes its open assignment (real data, no invented history).
INSERT INTO "fund_custodian_assignments" ("company_id", "fund_id", "custodian_party_id", "custodian_code_snapshot", "custodian_name_snapshot", "effective_from", "created_by_user_id")
SELECT f."company_id", f."id", f."custodian_party_id", p."party_code_no",
       LEFT(COALESCE(NULLIF(TRIM(p."party_name"), ''), NULLIF(TRIM(CONCAT_WS(' ', p."first_name", p."last_name")), ''), p."party_code_no"), 255),
       COALESCE(f."activated_at", f."created_at"), f."created_by_user_id"
FROM "funds" f
JOIN "parties" p ON p."id" = f."custodian_party_id"
WHERE f."deleted_at" IS NULL;
