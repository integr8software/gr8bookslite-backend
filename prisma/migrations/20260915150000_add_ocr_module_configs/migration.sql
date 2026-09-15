-- CreateTable
CREATE TABLE "ocr_module_configs" (
    "id" UUID NOT NULL,
    "company_id" INTEGER NOT NULL,
    "module_code" VARCHAR(30) NOT NULL,
    "module_name" VARCHAR(120) NOT NULL,
    "document_type" VARCHAR(150) NOT NULL,
    "category" VARCHAR(80) NOT NULL,
    "ocr_enabled" BOOLEAN NOT NULL DEFAULT true,
    "review_policy" VARCHAR(60) NOT NULL DEFAULT 'Always Require Review',
    "default_confidence_threshold" INTEGER NOT NULL DEFAULT 85,
    "extract_line_items" BOOLEAN NOT NULL DEFAULT true,
    "status" VARCHAR(30) NOT NULL DEFAULT 'Active',
    "field_rules" JSONB NOT NULL,
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ocr_module_configs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ocr_module_configs_company_id_module_code_key" ON "ocr_module_configs"("company_id", "module_code");

-- AddForeignKey
ALTER TABLE "ocr_module_configs" ADD CONSTRAINT "ocr_module_configs_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
