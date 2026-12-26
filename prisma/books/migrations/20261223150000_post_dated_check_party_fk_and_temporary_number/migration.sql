ALTER TABLE "post_dated_check_registries" ADD COLUMN "temporary_id" VARCHAR(100);

CREATE UNIQUE INDEX "post_dated_check_registries_company_branch_temporary_id_key" ON "post_dated_check_registries"("company_id", "branch_unit_id", "temporary_id");

CREATE INDEX "post_dated_check_registries_party_id_idx" ON "post_dated_check_registries"("party_id");

ALTER TABLE "post_dated_check_registries" ADD CONSTRAINT "post_dated_check_registries_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
