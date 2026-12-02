ALTER TABLE "bank_deposit_items" DROP CONSTRAINT "bank_deposit_items_bank_deposit_id_fkey";
ALTER TABLE "bank_deposit_items" DROP CONSTRAINT "bank_deposit_items_source_account_id_fkey";
ALTER TABLE "bank_deposits" DROP CONSTRAINT "bank_deposits_bank_account_id_fkey";

ALTER TABLE "bank_deposits" ADD CONSTRAINT "bank_deposits_bank_account_id_fkey"
  FOREIGN KEY ("bank_account_id") REFERENCES "bank_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bank_deposit_items" ADD CONSTRAINT "bank_deposit_items_bank_deposit_id_fkey"
  FOREIGN KEY ("bank_deposit_id") REFERENCES "bank_deposits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bank_deposit_items" ADD CONSTRAINT "bank_deposit_items_source_account_id_fkey"
  FOREIGN KEY ("source_account_id") REFERENCES "chart_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER INDEX "bank_deposit_items_company_id_branch_unit_id_source_type_source"
  RENAME TO "bank_deposit_items_company_id_branch_unit_id_source_type_so_idx";
