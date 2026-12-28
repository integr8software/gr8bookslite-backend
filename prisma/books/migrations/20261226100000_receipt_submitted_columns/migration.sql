ALTER TABLE "official_receipts" ADD COLUMN "submitted_by_user_id" INTEGER,
ADD COLUMN "submitted_at" TIMESTAMP(3);

ALTER TABLE "collection_receipts" ADD COLUMN "submitted_by_user_id" INTEGER,
ADD COLUMN "submitted_at" TIMESTAMP(3);

ALTER TABLE "acknowledgement_receipts" ADD COLUMN "submitted_by_user_id" INTEGER,
ADD COLUMN "submitted_at" TIMESTAMP(3);

ALTER TABLE "provisional_receipts" ADD COLUMN "submitted_by_user_id" INTEGER,
ADD COLUMN "submitted_at" TIMESTAMP(3);
