-- deleted_at now marks a soft delete only (decision 2026-12-12). Inactive accounts used to stamp it on deactivation;
-- clear it so they show again as inactive instead of looking deleted.
UPDATE "chart_accounts" SET "deleted_at" = NULL WHERE "status" = 'INACTIVE' AND "deleted_at" IS NOT NULL;
