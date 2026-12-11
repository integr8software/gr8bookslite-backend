-- CreateEnum
CREATE TYPE "BillingReturnTargetType" AS ENUM ('USER', 'BRANCH', 'SATELLITE', 'ADDITIONAL_COMPANY', 'SUBSCRIPTION');

-- CreateEnum
CREATE TYPE "BillingReturnRequestStatus" AS ENUM ('PENDING_REVIEW', 'APPROVED', 'REJECTED', 'CANCELED');

-- CreateTable
CREATE TABLE "billing_return_requests" (
    "id" SERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "billing_payment_attempt_id" INTEGER NOT NULL,
    "requested_by_user_id" INTEGER,
    "target_type" "BillingReturnTargetType" NOT NULL,
    "target_user_id" INTEGER,
    "target_unit_id" INTEGER,
    "reason" "BillingRefundReason" NOT NULL,
    "notes" TEXT,
    "suggested_amount_in_cents" INTEGER NOT NULL,
    "approved_amount_in_cents" INTEGER,
    "status" "BillingReturnRequestStatus" NOT NULL DEFAULT 'PENDING_REVIEW',
    "reviewed_by_user_id" INTEGER,
    "reviewed_at" TIMESTAMP(3),
    "review_notes" TEXT,
    "billing_refund_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "billing_return_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "billing_return_requests_billing_refund_id_key" ON "billing_return_requests"("billing_refund_id");

-- CreateIndex
CREATE INDEX "billing_return_requests_company_id_idx" ON "billing_return_requests"("company_id");

-- CreateIndex
CREATE INDEX "billing_return_requests_status_idx" ON "billing_return_requests"("status");

-- CreateIndex
CREATE INDEX "billing_return_requests_billing_payment_attempt_id_idx" ON "billing_return_requests"("billing_payment_attempt_id");

-- Only one open (PENDING_REVIEW) request per returned item. Not expressible in Prisma schema.
CREATE UNIQUE INDEX "billing_return_requests_open_target_key" ON "billing_return_requests"("company_id", "target_type", COALESCE("target_user_id", 0), COALESCE("target_unit_id", 0)) WHERE "status" = 'PENDING_REVIEW';

-- AddForeignKey
ALTER TABLE "billing_return_requests" ADD CONSTRAINT "billing_return_requests_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_return_requests" ADD CONSTRAINT "billing_return_requests_billing_payment_attempt_id_fkey" FOREIGN KEY ("billing_payment_attempt_id") REFERENCES "billing_payment_attempts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_return_requests" ADD CONSTRAINT "billing_return_requests_billing_refund_id_fkey" FOREIGN KEY ("billing_refund_id") REFERENCES "billing_refunds"("id") ON DELETE SET NULL ON UPDATE CASCADE;
