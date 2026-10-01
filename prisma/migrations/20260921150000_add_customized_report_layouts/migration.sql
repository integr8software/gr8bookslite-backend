CREATE TABLE "customized_report_layouts" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "module_code" VARCHAR(40) NOT NULL,
    "layout" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "customized_report_layouts_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "customized_report_layout_company_branch_module_key"
    ON "customized_report_layouts"("company_id", "branch_unit_id", "module_code");

CREATE INDEX "customized_report_layout_company_module_idx"
    ON "customized_report_layouts"("company_id", "module_code");

ALTER TABLE "customized_report_layouts"
    ADD CONSTRAINT "customized_report_layouts_company_id_fkey"
    FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "customized_report_layouts"
    ADD CONSTRAINT "customized_report_layouts_branch_unit_id_fkey"
    FOREIGN KEY ("branch_unit_id") REFERENCES "company_units"("id") ON DELETE CASCADE ON UPDATE CASCADE;
