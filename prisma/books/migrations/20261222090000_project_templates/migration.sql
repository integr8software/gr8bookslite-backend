CREATE TABLE "project_templates" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "template_name" VARCHAR(150) NOT NULL,
    "project_name" VARCHAR(150),
    "project_budget" DECIMAL(18,2),
    "address" VARCHAR(500),
    "project_description" VARCHAR(500),
    "status" "ProjectMaintenanceStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3),
    CONSTRAINT "project_templates_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "project_templates_company_id_idx" ON "project_templates"("company_id");

-- Case-insensitive uniqueness. Prisma schema cannot express this index.
CREATE UNIQUE INDEX "project_templates_company_name_key" ON "project_templates"("company_id", LOWER("template_name"));
