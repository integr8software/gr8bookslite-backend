CREATE TABLE "module_settings" (
  "id" BIGSERIAL PRIMARY KEY,
  "company_id" INTEGER NOT NULL,
  "module_code" VARCHAR(30) NOT NULL,
  "settings" JSONB NOT NULL,
  "updated_by_user_id" INTEGER,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX "module_settings_company_module_key" ON "module_settings"("company_id", "module_code");

ALTER TABLE "cash_advances" ADD COLUMN "date_needed_at" TIMESTAMP(3);
