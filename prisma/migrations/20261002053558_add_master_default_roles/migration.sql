-- CreateEnum
CREATE TYPE "master_default_role_applicabilities" AS ENUM ('ALL', 'NEW_ONLY', 'SELECTED');

-- CreateTable
CREATE TABLE "master_default_roles" (
    "id" SERIAL NOT NULL,
    "code" VARCHAR(100) NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "description" VARCHAR(500),
    "applicability" "master_default_role_applicabilities" NOT NULL DEFAULT 'ALL',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "system_codes" JSONB NOT NULL DEFAULT '[]',
    "permissions" JSONB NOT NULL DEFAULT '[]',
    "company_ids" JSONB NOT NULL DEFAULT '[]',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "master_default_roles_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "master_default_roles_code_key" ON "master_default_roles"("code");

-- CreateIndex
CREATE INDEX "master_default_roles_is_active_idx" ON "master_default_roles"("is_active");
