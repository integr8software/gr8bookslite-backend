ALTER TYPE "BankDepositStatus" ADD VALUE IF NOT EXISTS 'FOR_APPROVAL';
ALTER TYPE "BankDepositStatus" ADD VALUE IF NOT EXISTS 'DISAPPROVED';

ALTER TABLE "bank_deposits"
  ADD COLUMN "attachments" JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN "updated_by_user_id" INTEGER,
  ADD COLUMN "disapproved_by_user_id" INTEGER,
  ADD COLUMN "disapproved_at" TIMESTAMP(3);
