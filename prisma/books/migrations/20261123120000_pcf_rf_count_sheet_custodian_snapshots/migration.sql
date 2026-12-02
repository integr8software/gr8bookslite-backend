-- PCF/RF Count Sheet custodian snapshots, named like other transactions' party snapshots
-- (party_code_snapshot VARCHAR(80), party_name_snapshot VARCHAR(255)).

-- 1. The custodian name is a snapshot taken on save; renamed in place so saved names are kept.
ALTER TABLE "pcf_rf_count_sheets" RENAME COLUMN "custodian_name" TO "custodian_name_snapshot";
ALTER TABLE "pcf_rf_count_sheets" ALTER COLUMN "custodian_name_snapshot" TYPE VARCHAR(255);

-- 2. Custodian code snapshot, filled from the linked employee party where the sheet has one.
ALTER TABLE "pcf_rf_count_sheets" ADD COLUMN "custodian_code_snapshot" VARCHAR(80);
UPDATE "pcf_rf_count_sheets" s
SET "custodian_code_snapshot" = p."party_code_no"
FROM "parties" p
WHERE p."id" = s."custodian_party_id";
