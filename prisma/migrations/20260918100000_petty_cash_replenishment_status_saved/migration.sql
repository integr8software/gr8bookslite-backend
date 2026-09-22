-- Align Petty Cash Replenishment approval completion with Petty Cash Voucher.
ALTER TABLE "petty_cash_replenishments" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "petty_cash_replenishments" ALTER COLUMN "status" TYPE TEXT USING "status"::TEXT;
UPDATE "petty_cash_replenishments" SET "status" = 'SAVED' WHERE "status" = 'POSTED';
DROP TYPE "PettyCashReplenishmentStatus";
CREATE TYPE "PettyCashReplenishmentStatus" AS ENUM ('DRAFT', 'FOR_APPROVAL', 'SAVED', 'DISAPPROVED', 'CANCELLED', 'CLOSED');
ALTER TABLE "petty_cash_replenishments" ALTER COLUMN "status" TYPE "PettyCashReplenishmentStatus" USING "status"::"PettyCashReplenishmentStatus";
ALTER TABLE "petty_cash_replenishments" ALTER COLUMN "status" SET DEFAULT 'DRAFT';
