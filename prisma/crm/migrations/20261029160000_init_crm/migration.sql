-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "LeadStatus" AS ENUM ('NEW', 'CONTACTED', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION', 'CONVERTED', 'UNQUALIFIED');

-- CreateEnum
CREATE TYPE "LeadSource" AS ENUM ('WEBSITE', 'FACEBOOK', 'REFERRAL', 'EMAIL_CAMPAIGN', 'COLD_CALL', 'EVENT', 'OTHER');

-- CreateTable
CREATE TABLE "crm_leads" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER,
    "lead_no" VARCHAR(50) NOT NULL,
    "company_name" VARCHAR(255) NOT NULL,
    "contact_person" VARCHAR(255) NOT NULL,
    "position" VARCHAR(150),
    "email" VARCHAR(255),
    "contact_no" VARCHAR(50),
    "address" VARCHAR(500),
    "status" "LeadStatus" NOT NULL DEFAULT 'NEW',
    "source" "LeadSource" NOT NULL DEFAULT 'OTHER',
    "custom_source" VARCHAR(100),
    "estimated_value" DECIMAL(18,2) DEFAULT 0,
    "assigned_to_user_id" INTEGER,
    "assigned_to_name" VARCHAR(255),
    "qualification_notes" TEXT,
    "disqualification_reason" VARCHAR(255),
    "converted_at" TIMESTAMP(3),
    "converted_account_id" BIGINT,
    "converted_contact_id" BIGINT,
    "converted_opportunity_id" BIGINT,
    "notes" TEXT,
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "crm_leads_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "crm_leads_company_id_status_idx" ON "crm_leads"("company_id", "status");

-- CreateIndex
CREATE INDEX "crm_leads_company_id_source_idx" ON "crm_leads"("company_id", "source");

-- CreateIndex
CREATE INDEX "crm_leads_company_id_assigned_to_user_id_idx" ON "crm_leads"("company_id", "assigned_to_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "crm_leads_company_id_lead_no_key" ON "crm_leads"("company_id", "lead_no");
