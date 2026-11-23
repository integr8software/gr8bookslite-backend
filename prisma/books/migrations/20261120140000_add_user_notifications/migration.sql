CREATE TABLE "user_notifications" (
    "id" UUID NOT NULL,
    "company_id" INTEGER NOT NULL,
    "user_id" INTEGER NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "body" VARCHAR(500) NOT NULL,
    "module_scope" VARCHAR(40) NOT NULL,
    "reference_id" VARCHAR(100) NOT NULL,
    "is_read" BOOLEAN NOT NULL DEFAULT false,
    "read_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_notifications_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "user_notifications_company_user_created_at_idx"
ON "user_notifications"("company_id", "user_id", "created_at");

CREATE INDEX "user_notifications_user_read_idx"
ON "user_notifications"("user_id", "is_read");
