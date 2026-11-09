ALTER TABLE "journal_vouchers"
ADD COLUMN "temporary_id" VARCHAR(100),
ADD COLUMN "attachments" JSONB NOT NULL DEFAULT '[]';
