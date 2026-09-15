-- AlterTable
ALTER TABLE "credit_memos" ADD COLUMN "project_id" BIGINT;

-- AlterTable
ALTER TABLE "debit_memos" ADD COLUMN "project_id" BIGINT;

-- Backfill project_id for existing credit memos
UPDATE "credit_memos" cm
SET "project_id" = pm.id
FROM "project_maintenance" pm
WHERE cm.company_id = pm.company_id
  AND (
    (cm.project_code IS NOT NULL AND cm.project_code <> '' AND LOWER(cm.project_code) = LOWER(pm.project_code))
    OR (cm.project_name IS NOT NULL AND cm.project_name <> '' AND LOWER(cm.project_name) = LOWER(pm.project_name))
  )
  AND pm.deleted_at IS NULL;

-- Backfill project_id for existing debit memos
UPDATE "debit_memos" dm
SET "project_id" = pm.id
FROM "project_maintenance" pm
WHERE dm.company_id = pm.company_id
  AND (
    (dm.project_code IS NOT NULL AND dm.project_code <> '' AND LOWER(dm.project_code) = LOWER(pm.project_code))
    OR (dm.project_name IS NOT NULL AND dm.project_name <> '' AND LOWER(dm.project_name) = LOWER(pm.project_name))
  )
  AND pm.deleted_at IS NULL;

-- CreateIndex
CREATE INDEX "credit_memos_project_id_idx" ON "credit_memos"("project_id");

-- CreateIndex
CREATE INDEX "debit_memos_project_id_idx" ON "debit_memos"("project_id");

-- AddForeignKey
ALTER TABLE "credit_memos" ADD CONSTRAINT "credit_memos_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project_maintenance"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "debit_memos" ADD CONSTRAINT "debit_memos_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project_maintenance"("id") ON DELETE SET NULL ON UPDATE CASCADE;
