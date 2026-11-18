-- AlterEnum
ALTER TYPE "BillingPaymentPurpose" ADD VALUE 'ADDITIONAL_SATELLITE';

-- AlterTable
ALTER TABLE "add_ons" ADD COLUMN "usage_metric" "SubscriptionUsageMetric";

-- CreateIndex
CREATE UNIQUE INDEX "add_ons_usage_metric_key" ON "add_ons"("usage_metric");

-- Built-in usage add-ons. They start INACTIVE, so plan unit prices keep applying until a Super Admin sets and activates a price.
INSERT INTO "add_ons" ("code", "name", "description", "currency", "status", "is_active", "usage_metric", "updated_at")
VALUES
    ('USAGE_BRANCH', 'Additional Branch', 'Price per extra branch above the plan''s included branches.', 'PHP', 'INACTIVE', false, 'BRANCH', CURRENT_TIMESTAMP),
    ('USAGE_SATELLITE', 'Additional Satellite', 'Price per extra satellite unit. While inactive, satellites are billed as branches.', 'PHP', 'INACTIVE', false, 'SATELLITE', CURRENT_TIMESTAMP),
    ('USAGE_USER', 'Additional User', 'Price per extra user above the plan''s included users.', 'PHP', 'INACTIVE', false, 'USER', CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "add_on_prices" ("add_on_id", "billing_cycle", "interval_count", "interval_unit", "price_in_cents", "is_active", "updated_at")
SELECT a."id", c."cycle"::"BillingCycle", 1, c."unit"::"BillingIntervalUnit", 0, false, CURRENT_TIMESTAMP
FROM "add_ons" a
CROSS JOIN (VALUES ('MONTHLY', 'MONTH'), ('YEARLY', 'YEAR')) AS c("cycle", "unit")
WHERE a."usage_metric" IS NOT NULL
ON CONFLICT ("add_on_id", "billing_cycle") DO NOTHING;
