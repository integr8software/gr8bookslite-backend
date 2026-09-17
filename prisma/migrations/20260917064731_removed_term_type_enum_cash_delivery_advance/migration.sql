/*
  Warnings:

  - The values [ADVANCE_PAYMENT,CASH_ON_DELIVERY,CASH] on the enum `TermType` will be removed. If these variants are still used in the database, this will fail.

*/
-- AlterEnum
BEGIN;
CREATE TYPE "TermType_new" AS ENUM ('CREDIT');
ALTER TABLE "public"."terms" ALTER COLUMN "term_type" DROP DEFAULT;
ALTER TABLE "terms" ALTER COLUMN "term_type" TYPE "TermType_new" USING ("term_type"::text::"TermType_new");
ALTER TYPE "TermType" RENAME TO "TermType_old";
ALTER TYPE "TermType_new" RENAME TO "TermType";
DROP TYPE "public"."TermType_old";
ALTER TABLE "terms" ALTER COLUMN "term_type" SET DEFAULT 'CREDIT';
COMMIT;
