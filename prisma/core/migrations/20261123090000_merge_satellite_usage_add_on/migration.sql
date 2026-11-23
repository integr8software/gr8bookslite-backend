-- Branches and satellites share one usage add-on (one status and price); satellites are counted as branches.
-- Usage add-ons cannot be granted, so no company_subscription_add_ons rows reference USAGE_SATELLITE; its prices cascade.
DELETE FROM "add_ons" WHERE "code" = 'USAGE_SATELLITE';

UPDATE "add_ons"
SET "name" = 'Additional Branch / Satellite',
    "description" = 'Price per extra branch or satellite above the plan''s included branches.',
    "updated_at" = CURRENT_TIMESTAMP
WHERE "code" = 'USAGE_BRANCH';
