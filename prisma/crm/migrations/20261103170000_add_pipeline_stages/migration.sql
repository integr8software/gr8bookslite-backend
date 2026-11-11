-- CreateTable
CREATE TABLE "crm_pipeline_stages" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "code" VARCHAR(50) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" TEXT,
    "default_probability" INTEGER NOT NULL DEFAULT 10,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "color" VARCHAR(50),
    "is_won" BOOLEAN NOT NULL DEFAULT false,
    "is_lost" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "crm_pipeline_stages_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "crm_opportunities" 
    ADD COLUMN "stage_id" BIGINT,
    ADD COLUMN "custom_stage_name" VARCHAR(100),
    ADD COLUMN "stage_entered_at" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP,
    ADD COLUMN "product_name" VARCHAR(255);

-- CreateIndex
CREATE UNIQUE INDEX "crm_pipeline_stages_company_id_code_key" ON "crm_pipeline_stages"("company_id", "code");

-- CreateIndex
CREATE INDEX "crm_pipeline_stages_company_id_sort_order_idx" ON "crm_pipeline_stages"("company_id", "sort_order");
