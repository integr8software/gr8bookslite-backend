CREATE TABLE "chart_account_replacement_backups" (
    "id" UUID NOT NULL,
    "company_id" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "replacement_ids" JSONB NOT NULL DEFAULT '[]'::jsonb,
    "created_by_user_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "restored_by_user_id" INTEGER,
    "restored_at" TIMESTAMP(3),
    CONSTRAINT "chart_account_replacement_backups_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "chart_account_replacement_backups_company_created_idx"
ON "chart_account_replacement_backups"("company_id", "created_at");
