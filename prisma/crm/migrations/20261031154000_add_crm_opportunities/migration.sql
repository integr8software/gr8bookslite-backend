-- CreateEnum
CREATE TYPE "OpportunityStage" AS ENUM ('DISCOVERY', 'QUALIFICATION', 'PROPOSAL', 'NEGOTIATION', 'CLOSED_WON', 'CLOSED_LOST');

-- CreateEnum
CREATE TYPE "OpportunityType" AS ENUM ('NEW_BUSINESS', 'EXISTING_BUSINESS', 'UPSELL', 'RENEWAL');

-- CreateTable
CREATE TABLE "crm_opportunities" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER,
    "opportunity_no" VARCHAR(50) NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "description" TEXT,
    "stage" "OpportunityStage" NOT NULL DEFAULT 'DISCOVERY',
    "type" "OpportunityType" NOT NULL DEFAULT 'NEW_BUSINESS',
    "amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "probability" INTEGER NOT NULL DEFAULT 10,
    "expected_close_date" TIMESTAMP(3),
    "actual_close_date" TIMESTAMP(3),
    "account_name" VARCHAR(255) NOT NULL,
    "contact_person" VARCHAR(255),
    "contact_email" VARCHAR(255),
    "contact_phone" VARCHAR(50),
    "lead_id" BIGINT,
    "assigned_to_user_id" INTEGER,
    "assigned_to_name" VARCHAR(255),
    "win_loss_reason" VARCHAR(255),
    "competition_notes" TEXT,
    "notes" TEXT,
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "crm_opportunities_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "crm_opportunities_company_id_stage_idx" ON "crm_opportunities"("company_id", "stage");

-- CreateIndex
CREATE INDEX "crm_opportunities_company_id_assigned_to_user_id_idx" ON "crm_opportunities"("company_id", "assigned_to_user_id");

-- CreateIndex
CREATE INDEX "crm_opportunities_company_id_expected_close_date_idx" ON "crm_opportunities"("company_id", "expected_close_date");

-- CreateIndex
CREATE UNIQUE INDEX "crm_opportunities_company_id_opportunity_no_key" ON "crm_opportunities"("company_id", "opportunity_no");
