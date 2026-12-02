ALTER TABLE "purchase_request"
ADD COLUMN "attachments" JSONB NOT NULL DEFAULT '[]';
