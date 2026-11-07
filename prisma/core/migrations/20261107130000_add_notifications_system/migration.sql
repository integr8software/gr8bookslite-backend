-- CreateEnum
CREATE TYPE "NotificationCategory" AS ENUM ('APPROVAL', 'ANNOUNCEMENT', 'SYSTEM', 'BILLING');

-- CreateEnum
CREATE TYPE "NotificationAudienceScope" AS ENUM ('DIRECT_USERS', 'EVERYONE', 'SPECIFIC_COMPANIES_ALL', 'SPECIFIC_COMPANIES_ROLE');

-- CreateTable
CREATE TABLE "notifications" (
    "id" BIGSERIAL NOT NULL,
    "category" "NotificationCategory" NOT NULL,
    "type" VARCHAR(80) NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "body" TEXT NOT NULL,
    "href" VARCHAR(500) NOT NULL,
    "company_id" INTEGER,
    "branch_unit_id" INTEGER,
    "actor_user_id" INTEGER,
    "audience_scope" "NotificationAudienceScope" NOT NULL DEFAULT 'DIRECT_USERS',
    "target_membership_role" "MembershipRole",
    "idempotency_key" VARCHAR(255),
    "metadata" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_company_targets" (
    "id" BIGSERIAL NOT NULL,
    "notification_id" BIGINT NOT NULL,
    "company_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_company_targets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_recipients" (
    "id" BIGSERIAL NOT NULL,
    "notification_id" BIGINT NOT NULL,
    "user_id" INTEGER NOT NULL,
    "company_id" INTEGER,
    "is_read" BOOLEAN NOT NULL DEFAULT false,
    "read_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_recipients_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "notifications_idempotency_key_key" ON "notifications"("idempotency_key");

-- CreateIndex
CREATE INDEX "notifications_company_id_created_at_idx" ON "notifications"("company_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "notifications_category_created_at_idx" ON "notifications"("category", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "notification_company_targets_notification_id_company_id_key" ON "notification_company_targets"("notification_id", "company_id");

-- CreateIndex
CREATE INDEX "notification_company_targets_company_id_idx" ON "notification_company_targets"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "notification_recipients_notification_id_user_id_key" ON "notification_recipients"("notification_id", "user_id");

-- CreateIndex
CREATE INDEX "notification_recipients_user_id_company_id_is_read_created__idx" ON "notification_recipients"("user_id", "company_id", "is_read", "created_at" DESC);

-- CreateIndex
CREATE INDEX "notification_recipients_user_id_is_read_created_at_idx" ON "notification_recipients"("user_id", "is_read", "created_at" DESC);

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_company_targets" ADD CONSTRAINT "notification_company_targets_notification_id_fkey" FOREIGN KEY ("notification_id") REFERENCES "notifications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_company_targets" ADD CONSTRAINT "notification_company_targets_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_recipients" ADD CONSTRAINT "notification_recipients_notification_id_fkey" FOREIGN KEY ("notification_id") REFERENCES "notifications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_recipients" ADD CONSTRAINT "notification_recipients_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_recipients" ADD CONSTRAINT "notification_recipients_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
