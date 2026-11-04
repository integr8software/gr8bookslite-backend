-- AlterTable
ALTER TABLE "modules" ADD COLUMN     "system" TEXT NOT NULL DEFAULT 'BOOKS';

-- CreateIndex
CREATE INDEX "modules_system_idx" ON "modules"("system");
