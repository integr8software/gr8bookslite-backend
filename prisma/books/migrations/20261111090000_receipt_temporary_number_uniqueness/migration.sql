CREATE UNIQUE INDEX "official_receipts_company_branch_temporary_id_key"
  ON "official_receipts"("company_id", "branch_unit_id", "temporary_id");

CREATE UNIQUE INDEX "collection_receipts_company_branch_temporary_id_key"
  ON "collection_receipts"("company_id", "branch_unit_id", "temporary_id");

CREATE UNIQUE INDEX "acknowledgement_receipts_company_branch_temporary_id_key"
  ON "acknowledgement_receipts"("company_id", "branch_unit_id", "temporary_id");

CREATE UNIQUE INDEX "provisional_receipts_company_branch_temporary_id_key"
  ON "provisional_receipts"("company_id", "branch_unit_id", "temporary_id");
