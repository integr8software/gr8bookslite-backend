-- DropForeignKey
ALTER TABLE "credit_memo_details" DROP CONSTRAINT IF EXISTS "credit_memo_details_account_id_fkey";
ALTER TABLE "credit_memo_details" DROP CONSTRAINT IF EXISTS "credit_memo_details_branch_unit_id_fkey";
ALTER TABLE "credit_memo_details" DROP CONSTRAINT IF EXISTS "credit_memo_details_company_id_fkey";
ALTER TABLE "credit_memo_details" DROP CONSTRAINT IF EXISTS "credit_memo_details_credit_memo_id_fkey";
ALTER TABLE "credit_memo_details" DROP CONSTRAINT IF EXISTS "credit_memo_details_responsibility_center_id_fkey";

-- DropForeignKey
ALTER TABLE "debit_memo_details" DROP CONSTRAINT IF EXISTS "debit_memo_details_account_id_fkey";
ALTER TABLE "debit_memo_details" DROP CONSTRAINT IF EXISTS "debit_memo_details_branch_unit_id_fkey";
ALTER TABLE "debit_memo_details" DROP CONSTRAINT IF EXISTS "debit_memo_details_company_id_fkey";
ALTER TABLE "debit_memo_details" DROP CONSTRAINT IF EXISTS "debit_memo_details_debit_memo_id_fkey";
ALTER TABLE "debit_memo_details" DROP CONSTRAINT IF EXISTS "debit_memo_details_responsibility_center_id_fkey";

-- DropTable
DROP TABLE IF EXISTS "credit_memo_details";

-- DropTable
DROP TABLE IF EXISTS "debit_memo_details";
