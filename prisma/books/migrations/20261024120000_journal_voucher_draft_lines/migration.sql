ALTER TABLE "journal_vouchers" ADD COLUMN "draft_lines" JSONB NOT NULL DEFAULT '[]'::jsonb;
