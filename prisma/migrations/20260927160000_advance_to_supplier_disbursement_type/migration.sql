ALTER TABLE "advances_to_suppliers" RENAME COLUMN "expense_type_id" TO "disbursement_type_id";
ALTER TABLE "advances_to_suppliers" RENAME COLUMN "expense_type_snapshot" TO "disbursement_type_snapshot";
ALTER INDEX "advances_to_suppliers_expense_type_id_idx" RENAME TO "advances_to_suppliers_disbursement_type_id_idx";
ALTER TABLE "advances_to_suppliers" RENAME CONSTRAINT "advances_to_suppliers_expense_type_id_fkey" TO "advances_to_suppliers_disbursement_type_id_fkey";