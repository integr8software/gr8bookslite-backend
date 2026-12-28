-- AlterTable
ALTER TABLE "users" ADD COLUMN "active_session_id" TEXT,
ADD COLUMN "active_session_expires_at" TIMESTAMP(3);
