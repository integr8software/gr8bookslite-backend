-- CreateEnum
CREATE TYPE "NotificationSystem" AS ENUM ('ALL', 'BOOKS', 'PAYROLL', 'CRM');

-- CreateEnum
CREATE TYPE "AnnouncementCategory" AS ENUM ('RELEASE_NOTE', 'PLANNED_MAINTENANCE', 'OUTAGE_ADVISORY', 'GENERAL');

-- CreateEnum
CREATE TYPE "AnnouncementStatus" AS ENUM ('DRAFT', 'SCHEDULED', 'PUBLISHED', 'ARCHIVED');

-- AlterTable
ALTER TABLE "notifications" ADD COLUMN "target_system" "NotificationSystem" NOT NULL DEFAULT 'ALL';

-- CreateIndex
CREATE INDEX "notifications_target_system_created_at_idx" ON "notifications"("target_system", "created_at" DESC);

-- CreateTable
CREATE TABLE "announcements" (
    "id" SERIAL NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "summary" VARCHAR(500),
    "content" TEXT NOT NULL,
    "category" "AnnouncementCategory" NOT NULL DEFAULT 'GENERAL',
    "target_system" "NotificationSystem" NOT NULL DEFAULT 'ALL',
    "audience_scope" "NotificationAudienceScope" NOT NULL DEFAULT 'EVERYONE',
    "target_membership_role" "MembershipRole",
    "status" "AnnouncementStatus" NOT NULL DEFAULT 'DRAFT',
    "scheduled_at" TIMESTAMP(3),
    "published_at" TIMESTAMP(3),
    "created_by_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "announcements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "announcement_company_targets" (
    "id" SERIAL NOT NULL,
    "announcement_id" INTEGER NOT NULL,
    "company_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "announcement_company_targets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "announcements_status_published_at_idx" ON "announcements"("status", "published_at");

-- CreateIndex
CREATE INDEX "announcements_target_system_status_idx" ON "announcements"("target_system", "status");

-- CreateIndex
CREATE UNIQUE INDEX "announcement_company_targets_announcement_id_company_id_key" ON "announcement_company_targets"("announcement_id", "company_id");

-- CreateIndex
CREATE INDEX "announcement_company_targets_company_id_idx" ON "announcement_company_targets"("company_id");

-- AddForeignKey
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "announcement_company_targets" ADD CONSTRAINT "announcement_company_targets_announcement_id_fkey" FOREIGN KEY ("announcement_id") REFERENCES "announcements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "announcement_company_targets" ADD CONSTRAINT "announcement_company_targets_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
