ALTER TABLE "approval_transactions" ADD COLUMN "rule_name" TEXT NOT NULL DEFAULT '',
ADD COLUMN "module_name" TEXT NOT NULL DEFAULT '',
ADD COLUMN "is_sequential" BOOLEAN NOT NULL DEFAULT false;

UPDATE "approval_transactions" AS t
SET "rule_name" = r."route_name",
    "module_name" = r."module_name",
    "is_sequential" = (r."rule_type" = 'amount' OR s."type" = 'Level-based')
FROM "approval_rules" AS r
JOIN "approver_setups" AS s ON s."id" = r."approver_setup_id"
WHERE r."id" = t."rule_id";

ALTER TABLE "approval_transactions" DROP CONSTRAINT "approval_transactions_rule_id_fkey";
ALTER TABLE "approval_transactions" ALTER COLUMN "rule_id" DROP NOT NULL;
ALTER TABLE "approval_transactions" ADD CONSTRAINT "approval_transactions_rule_id_fkey" FOREIGN KEY ("rule_id") REFERENCES "approval_rules"("id") ON DELETE SET NULL ON UPDATE CASCADE;
