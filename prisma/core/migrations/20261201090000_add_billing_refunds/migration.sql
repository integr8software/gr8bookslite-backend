-- CreateEnum
CREATE TYPE "BillingRefundStatus" AS ENUM ('PENDING', 'SUCCEEDED', 'FAILED');

-- CreateEnum
CREATE TYPE "BillingRefundReason" AS ENUM ('DUPLICATE', 'FRAUDULENT', 'REQUESTED_BY_CUSTOMER', 'OTHERS');

-- CreateTable
CREATE TABLE "billing_refunds" (
    "id" SERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "billing_payment_attempt_id" INTEGER NOT NULL,
    "requested_by_user_id" INTEGER,
    "billing_provider" "BillingProvider" NOT NULL DEFAULT 'PAYMONGO',
    "external_refund_id" TEXT,
    "amount_in_cents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'PHP',
    "reason" "BillingRefundReason" NOT NULL,
    "notes" TEXT,
    "status" "BillingRefundStatus" NOT NULL DEFAULT 'PENDING',
    "failure_message" TEXT,
    "raw_provider_payload" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "billing_refunds_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "billing_refunds_external_refund_id_key" ON "billing_refunds"("external_refund_id");

-- CreateIndex
CREATE INDEX "billing_refunds_billing_payment_attempt_id_idx" ON "billing_refunds"("billing_payment_attempt_id");

-- CreateIndex
CREATE INDEX "billing_refunds_company_id_idx" ON "billing_refunds"("company_id");

-- AddForeignKey
ALTER TABLE "billing_refunds" ADD CONSTRAINT "billing_refunds_billing_payment_attempt_id_fkey" FOREIGN KEY ("billing_payment_attempt_id") REFERENCES "billing_payment_attempts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "billing_refunds" ADD CONSTRAINT "billing_refunds_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
