ALTER TABLE "journal_vouchers" ADD COLUMN "source_details" JSONB NOT NULL DEFAULT '[]'::jsonb;
