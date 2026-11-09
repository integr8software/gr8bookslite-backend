ALTER TABLE "official_receipts" ADD COLUMN "temporary_id" VARCHAR(100);
ALTER TABLE "acknowledgement_receipts" ADD COLUMN "temporary_id" VARCHAR(100);
ALTER TABLE "provisional_receipts" ADD COLUMN "temporary_id" VARCHAR(100);
