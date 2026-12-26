CREATE TYPE "PostDatedCheckStatus" AS ENUM ('DRAFT', 'FOR_APPROVAL', 'DISAPPROVED', 'POSTED', 'CANCELLED');

CREATE TYPE "PostDatedCheckType" AS ENUM ('LODGMENT', 'RELEASE');

CREATE TABLE "post_dated_check_registries" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "registry_no" VARCHAR(80) NOT NULL,
    "registry_date" DATE NOT NULL,
    "type" "PostDatedCheckType" NOT NULL,
    "party_id" BIGINT NOT NULL,
    "party_code_snapshot" VARCHAR(80) NOT NULL,
    "party_name_snapshot" VARCHAR(500) NOT NULL,
    "remarks" VARCHAR(500),
    "total_amount" DECIMAL(18,2) NOT NULL,
    "status" "PostDatedCheckStatus" NOT NULL DEFAULT 'DRAFT',
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "submitted_by_user_id" INTEGER,
    "submitted_at" TIMESTAMP(3),
    "posted_by_user_id" INTEGER,
    "posted_at" TIMESTAMP(3),
    "disapproved_by_user_id" INTEGER,
    "disapproved_at" TIMESTAMP(3),
    "cancelled_by_user_id" INTEGER,
    "cancelled_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "post_dated_check_registries_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "post_dated_check_details" (
    "id" BIGSERIAL NOT NULL,
    "registry_id" BIGINT NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "line_number" INTEGER NOT NULL,
    "pdc_date" DATE NOT NULL,
    "pdc_bank" VARCHAR(120) NOT NULL,
    "pdc_no" VARCHAR(120) NOT NULL,
    "reference_no" VARCHAR(120),
    "amount" DECIMAL(18,2) NOT NULL,
    "source_detail_id" BIGINT,
    "active_source_detail_id" BIGINT,
    "active_check_key" TEXT,

    CONSTRAINT "post_dated_check_details_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "post_dated_check_details_amount_check" CHECK ("amount" > 0),
    CONSTRAINT "post_dated_check_details_active_source_check" CHECK (
        "active_source_detail_id" IS NULL
        OR ("source_detail_id" IS NOT NULL AND "active_source_detail_id" = "source_detail_id")
    )
);

CREATE UNIQUE INDEX "post_dated_check_registries_company_branch_registry_no_key" ON "post_dated_check_registries"("company_id", "branch_unit_id", "registry_no");

CREATE INDEX "post_dated_check_registries_scope_status_idx" ON "post_dated_check_registries"("company_id", "branch_unit_id", "status");

CREATE INDEX "post_dated_check_registries_scope_party_idx" ON "post_dated_check_registries"("company_id", "branch_unit_id", "party_id");

CREATE UNIQUE INDEX "post_dated_check_details_registry_line_key" ON "post_dated_check_details"("registry_id", "line_number");

CREATE UNIQUE INDEX "post_dated_check_details_active_source_key" ON "post_dated_check_details"("active_source_detail_id");

CREATE UNIQUE INDEX "post_dated_check_details_company_active_check_key" ON "post_dated_check_details"("company_id", "active_check_key");

CREATE INDEX "post_dated_check_details_source_detail_id_idx" ON "post_dated_check_details"("source_detail_id");

ALTER TABLE "post_dated_check_details" ADD CONSTRAINT "post_dated_check_details_registry_id_fkey" FOREIGN KEY ("registry_id") REFERENCES "post_dated_check_registries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "post_dated_check_details" ADD CONSTRAINT "post_dated_check_details_source_detail_id_fkey" FOREIGN KEY ("source_detail_id") REFERENCES "post_dated_check_details"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
