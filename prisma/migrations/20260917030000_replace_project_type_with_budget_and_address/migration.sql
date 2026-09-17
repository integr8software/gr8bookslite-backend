ALTER TABLE "project_maintenance"
DROP COLUMN "type",
ADD COLUMN "project_budget" DECIMAL(18,2) NOT NULL DEFAULT 0,
ADD COLUMN "address" VARCHAR(500);

DROP TYPE "ProjectMaintenanceType";
