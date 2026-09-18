-- Migrate PettyCashVoucherStatus from POSTED to SAVED
ALTER TABLE "petty_cash_vouchers" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "petty_cash_vouchers" ALTER COLUMN "status" TYPE TEXT USING "status"::TEXT;
UPDATE "petty_cash_vouchers" SET "status" = 'SAVED' WHERE "status" = 'POSTED';
DROP TYPE "PettyCashVoucherStatus";
CREATE TYPE "PettyCashVoucherStatus" AS ENUM ('DRAFT', 'FOR_APPROVAL', 'SAVED', 'DISAPPROVED', 'CANCELLED', 'CLOSED');
ALTER TABLE "petty_cash_vouchers" ALTER COLUMN "status" TYPE "PettyCashVoucherStatus" USING "status"::"PettyCashVoucherStatus";
ALTER TABLE "petty_cash_vouchers" ALTER COLUMN "status" SET DEFAULT 'DRAFT';
