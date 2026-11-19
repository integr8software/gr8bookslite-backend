-- CreateEnum
CREATE TYPE "CompanySubscriptionAddOnStatus" AS ENUM ('ACTIVE', 'CANCELED');

-- AlterEnum
ALTER TYPE "BillingPaymentPurpose" ADD VALUE 'RENEWAL_ADDON';

-- CreateTable
CREATE TABLE "add_ons" (
    "id" SERIAL NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "currency" TEXT NOT NULL DEFAULT 'PHP',
    "status" "SubscriptionPlanStatus" NOT NULL DEFAULT 'ACTIVE',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "add_ons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "add_on_prices" (
    "id" SERIAL NOT NULL,
    "add_on_id" INTEGER NOT NULL,
    "billing_cycle" "BillingCycle" NOT NULL,
    "interval_count" INTEGER NOT NULL DEFAULT 1,
    "interval_unit" "BillingIntervalUnit" NOT NULL,
    "price_in_cents" INTEGER NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "add_on_prices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "add_on_modules" (
    "id" SERIAL NOT NULL,
    "add_on_id" INTEGER NOT NULL,
    "module_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "add_on_modules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "company_subscription_add_ons" (
    "id" SERIAL NOT NULL,
    "company_subscription_id" INTEGER NOT NULL,
    "add_on_id" INTEGER NOT NULL,
    "billing_cycle" "BillingCycle" NOT NULL,
    "price_in_cents" INTEGER NOT NULL,
    "status" "CompanySubscriptionAddOnStatus" NOT NULL DEFAULT 'ACTIVE',
    "starts_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "canceled_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "company_subscription_add_ons_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "add_ons_code_key" ON "add_ons"("code");

-- CreateIndex
CREATE UNIQUE INDEX "add_on_prices_add_on_id_billing_cycle_key" ON "add_on_prices"("add_on_id", "billing_cycle");

-- CreateIndex
CREATE INDEX "add_on_modules_module_id_idx" ON "add_on_modules"("module_id");

-- CreateIndex
CREATE UNIQUE INDEX "add_on_modules_add_on_id_module_id_key" ON "add_on_modules"("add_on_id", "module_id");

-- CreateIndex
CREATE INDEX "company_subscription_add_ons_company_subscription_id_status_idx" ON "company_subscription_add_ons"("company_subscription_id", "status");

-- CreateIndex
CREATE INDEX "company_subscription_add_ons_add_on_id_idx" ON "company_subscription_add_ons"("add_on_id");

-- AddForeignKey
ALTER TABLE "add_on_prices" ADD CONSTRAINT "add_on_prices_add_on_id_fkey" FOREIGN KEY ("add_on_id") REFERENCES "add_ons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "add_on_modules" ADD CONSTRAINT "add_on_modules_add_on_id_fkey" FOREIGN KEY ("add_on_id") REFERENCES "add_ons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "add_on_modules" ADD CONSTRAINT "add_on_modules_module_id_fkey" FOREIGN KEY ("module_id") REFERENCES "modules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_subscription_add_ons" ADD CONSTRAINT "company_subscription_add_ons_company_subscription_id_fkey" FOREIGN KEY ("company_subscription_id") REFERENCES "company_subscriptions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_subscription_add_ons" ADD CONSTRAINT "company_subscription_add_ons_add_on_id_fkey" FOREIGN KEY ("add_on_id") REFERENCES "add_ons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
