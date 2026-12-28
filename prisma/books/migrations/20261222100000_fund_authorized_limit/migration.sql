CREATE TYPE "FundLimitRequestStatus" AS ENUM ('FOR_APPROVAL', 'APPROVED', 'DISAPPROVED', 'RETURNED', 'CANCELLED');

ALTER TABLE "funds" ADD COLUMN "authorized_limit_amount" DECIMAL(18,2);

UPDATE "funds" SET "authorized_limit_amount" = "authorized_amount" WHERE "authorized_amount" > 0;

CREATE TABLE "fund_limit_requests" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "fund_id" BIGINT NOT NULL,
    "transaction_no" VARCHAR(100) NOT NULL,
    "previous_amount" DECIMAL(18,2),
    "requested_amount" DECIMAL(18,2) NOT NULL,
    "status" "FundLimitRequestStatus" NOT NULL DEFAULT 'FOR_APPROVAL',
    "remarks" VARCHAR(500),
    "submitted_by_user_id" INTEGER,
    "submitted_at" TIMESTAMPTZ(3),
    "approved_by_user_id" INTEGER,
    "approved_at" TIMESTAMPTZ(3),
    "disapproved_by_user_id" INTEGER,
    "disapproved_at" TIMESTAMPTZ(3),
    "cancelled_by_user_id" INTEGER,
    "cancelled_at" TIMESTAMPTZ(3),
    "cancel_reason" VARCHAR(500),
    "created_by_user_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by_user_id" INTEGER,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fund_limit_requests_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "fund_limit_requests_company_transaction_no_key" ON "fund_limit_requests"("company_id", "transaction_no");
CREATE INDEX "fund_limit_requests_fund_status_idx" ON "fund_limit_requests"("fund_id", "status");

ALTER TABLE "fund_limit_requests" ADD CONSTRAINT "fund_limit_requests_fund_id_fkey" FOREIGN KEY ("fund_id") REFERENCES "funds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
