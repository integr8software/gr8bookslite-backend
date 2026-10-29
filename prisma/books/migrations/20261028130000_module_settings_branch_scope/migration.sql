ALTER TABLE "module_settings" ADD COLUMN "branch_unit_id" INTEGER;
ALTER TABLE "module_settings" ALTER COLUMN "updated_at" DROP DEFAULT;

DROP INDEX "module_settings_company_module_key";

CREATE UNIQUE INDEX "module_settings_company_branch_module_key"
  ON "module_settings"("company_id", "branch_unit_id", "module_code");

CREATE UNIQUE INDEX "module_settings_company_default_key"
  ON "module_settings"("company_id", "module_code")
  WHERE "branch_unit_id" IS NULL;
