-- AlterTable
ALTER TABLE "memberships" ADD COLUMN "cancel_at_period_end" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "company_units" ADD COLUMN "cancel_at_period_end" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "company_subscription_add_ons" ADD COLUMN "cancel_at_period_end" BOOLEAN NOT NULL DEFAULT false;
