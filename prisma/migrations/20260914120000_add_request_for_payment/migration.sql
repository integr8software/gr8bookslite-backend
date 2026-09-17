CREATE TYPE "RequestForPaymentStatus" AS ENUM ('DRAFT', 'FOR_APPROVAL', 'APPROVED', 'DISAPPROVED', 'CANCELLED', 'CLOSED');

CREATE TABLE "requests_for_payment" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER,
    "party_id" BIGINT,
    "responsibility_center_id" BIGINT,
    "bank_id" BIGINT,
    "transaction_no" VARCHAR(80) NOT NULL,
    "document_date" DATE NOT NULL,
    "date_needed" DATE NOT NULL,
    "party_code_snapshot" VARCHAR(80) NOT NULL,
    "party_name_snapshot" VARCHAR(255) NOT NULL,
    "party_tin_snapshot" VARCHAR(80),
    "party_address_snapshot" VARCHAR(500),
    "payment_method" VARCHAR(40) NOT NULL,
    "bank_account_no_snapshot" VARCHAR(80),
    "bank_name_snapshot" VARCHAR(255),
    "responsibility_center_code_snapshot" VARCHAR(80),
    "responsibility_center_snapshot" VARCHAR(150),
    "project_code" VARCHAR(80),
    "project_name" VARCHAR(255),
    "currency_code" VARCHAR(10) NOT NULL DEFAULT 'PHP',
    "exchange_rate" DECIMAL(18,6) NOT NULL DEFAULT 1.00,
    "amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "remarks" VARCHAR(500),
    "status" "RequestForPaymentStatus" NOT NULL DEFAULT 'DRAFT',
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "approved_by_user_id" INTEGER,
    "approved_at" TIMESTAMP(3),
    "disapproved_by_user_id" INTEGER,
    "disapproved_at" TIMESTAMP(3),
    "cancelled_by_user_id" INTEGER,
    "cancelled_at" TIMESTAMP(3),
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "requests_for_payment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "request_for_payment_details" (
    "id" BIGSERIAL NOT NULL,
    "request_for_payment_id" BIGINT NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER,
    "responsibility_center_id" BIGINT,
    "line_number" INTEGER NOT NULL,
    "date" DATE,
    "ref_type" VARCHAR(40),
    "ref_number" VARCHAR(120),
    "particulars" VARCHAR(500),
    "responsibility_center_code_snapshot" VARCHAR(80),
    "responsibility_center_snapshot" VARCHAR(150),
    "amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "remarks" VARCHAR(500),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "request_for_payment_details_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "requests_for_payment_company_transaction_no_key" ON "requests_for_payment"("company_id", "transaction_no");
CREATE INDEX "requests_for_payment_company_status_idx" ON "requests_for_payment"("company_id", "status");
CREATE INDEX "requests_for_payment_company_document_date_idx" ON "requests_for_payment"("company_id", "document_date");
CREATE UNIQUE INDEX "request_for_payment_details_request_line_key" ON "request_for_payment_details"("request_for_payment_id", "line_number");
CREATE INDEX "request_for_payment_details_company_idx" ON "request_for_payment_details"("company_id");
ALTER TABLE "requests_for_payment" ADD CONSTRAINT "requests_for_payment_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "request_for_payment_details" ADD CONSTRAINT "request_for_payment_details_request_for_payment_id_fkey" FOREIGN KEY ("request_for_payment_id") REFERENCES "requests_for_payment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "request_for_payment_details" ADD CONSTRAINT "request_for_payment_details_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
