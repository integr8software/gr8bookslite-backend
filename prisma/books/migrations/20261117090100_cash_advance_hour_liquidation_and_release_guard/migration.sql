-- AlterEnum
ALTER TYPE "TermDateMode" ADD VALUE IF NOT EXISTS 'HOUR';

-- AlterTable
ALTER TABLE "cash_advance_types" ADD COLUMN     "due_date_basis" VARCHAR(30),
ADD COLUMN     "default_payment_type_id" BIGINT;

-- AlterTable
ALTER TABLE "cash_advances" ADD COLUMN     "liquidation_due_at" TIMESTAMPTZ(3),
ADD COLUMN     "released_at" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "cash_advance_release_confirmations" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "cash_advance_id" BIGINT NOT NULL,
    "document_type" VARCHAR(2) NOT NULL,
    "document_id" BIGINT NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "existing_documents" JSONB NOT NULL,
    "confirmed_by_user_id" INTEGER,
    "confirmed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cash_advance_release_confirmations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "cash_advance_types_default_payment_type_id_idx" ON "cash_advance_types"("default_payment_type_id");

-- CreateIndex
CREATE INDEX "cash_advance_release_confirmations_company_id_cash_advance_id_idx" ON "cash_advance_release_confirmations"("company_id", "cash_advance_id");

-- CreateIndex
CREATE UNIQUE INDEX "cash_advance_release_confirmations_document_type_document_i_key" ON "cash_advance_release_confirmations"("document_type", "document_id", "cash_advance_id");

-- AddForeignKey
ALTER TABLE "cash_advance_types" ADD CONSTRAINT "cash_advance_types_default_payment_type_id_fkey" FOREIGN KEY ("default_payment_type_id") REFERENCES "payment_types"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_advance_release_confirmations" ADD CONSTRAINT "cash_advance_release_confirmations_cash_advance_id_fkey" FOREIGN KEY ("cash_advance_id") REFERENCES "cash_advances"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Data: preserve existing date-based due dates as exact instants (start of the due date).
UPDATE "cash_advances" SET "liquidation_due_at" = "liquidation_due_date"::timestamp AT TIME ZONE 'UTC'
WHERE "liquidation_due_date" IS NOT NULL AND "liquidation_due_at" IS NULL;

-- No "48 Hours" term is seeded here: the new TermDateMode value HOUR cannot be used in the same
-- transaction that adds it (Postgres 55P04) when migrations are applied together. Cash Advance Types
-- without a term already fall back to Module Settings defaultLiquidationHours (48 elapsed hours).
