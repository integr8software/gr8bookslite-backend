ALTER TABLE "revolving_fund_details"
ADD COLUMN "atc_treatment" VARCHAR(20) NOT NULL DEFAULT 'None';

ALTER TABLE "revolving_fund_replenishment_details"
ADD COLUMN "atc_treatment" VARCHAR(20) NOT NULL DEFAULT 'None';

UPDATE "revolving_fund_details"
SET "atc_treatment" = 'Inclusive'
WHERE "atc_id" IS NOT NULL;

UPDATE "revolving_fund_replenishment_details"
SET "atc_treatment" = 'Inclusive'
WHERE "atc_id" IS NOT NULL;
