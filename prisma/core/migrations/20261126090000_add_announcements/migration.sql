-- CreateEnum
CREATE TYPE "AnnouncementSeverity" AS ENUM ('INFO', 'WARNING', 'CRITICAL');

-- CreateEnum
CREATE TYPE "AnnouncementCompanyScope" AS ENUM ('ALL', 'SELECTED');

-- CreateEnum
CREATE TYPE "AnnouncementRecipientScope" AS ENUM ('ALL_ACCOUNTS', 'ADMINS_ONLY');

-- CreateEnum
CREATE TYPE "AnnouncementStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- CreateTable
CREATE TABLE "announcements" (
    "id" UUID NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "body" VARCHAR(2000) NOT NULL,
    "severity" "AnnouncementSeverity" NOT NULL,
    "company_scope" "AnnouncementCompanyScope" NOT NULL,
    "recipient_scope" "AnnouncementRecipientScope" NOT NULL,
    "status" "AnnouncementStatus" NOT NULL DEFAULT 'DRAFT',
    "publish_at" TIMESTAMP(3),
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_by_id" INTEGER NOT NULL,
    "updated_by_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3),

    CONSTRAINT "announcements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "announcement_companies" (
    "announcement_id" UUID NOT NULL,
    "company_id" INTEGER NOT NULL,

    CONSTRAINT "announcement_companies_pkey" PRIMARY KEY ("announcement_id","company_id")
);

-- CreateTable
CREATE TABLE "announcement_receipts" (
    "announcement_id" UUID NOT NULL,
    "user_id" INTEGER NOT NULL,
    "read_at" TIMESTAMP(3),
    "acknowledged_at" TIMESTAMP(3),

    CONSTRAINT "announcement_receipts_pkey" PRIMARY KEY ("announcement_id","user_id")
);

-- CreateIndex
CREATE INDEX "announcements_status_publish_at_expires_at_idx" ON "announcements"("status", "publish_at", "expires_at");

-- CreateIndex
CREATE INDEX "announcement_companies_company_id_idx" ON "announcement_companies"("company_id");

-- AddForeignKey
ALTER TABLE "announcement_companies" ADD CONSTRAINT "announcement_companies_announcement_id_fkey" FOREIGN KEY ("announcement_id") REFERENCES "announcements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "announcement_receipts" ADD CONSTRAINT "announcement_receipts_announcement_id_fkey" FOREIGN KEY ("announcement_id") REFERENCES "announcements"("id") ON DELETE CASCADE ON UPDATE CASCADE;
