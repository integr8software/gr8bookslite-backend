-- CreateEnum
CREATE TYPE "VehicleTypeStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateTable
CREATE TABLE "vehicle_types" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "code" VARCHAR(50) NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "description" VARCHAR(500),
    "status" "VehicleTypeStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_by_user_id" INTEGER,
    "updated_by_user_id" INTEGER,
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3),

    CONSTRAINT "vehicle_types_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "vehicle_types_company_code_key" ON "vehicle_types"("company_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "vehicle_types_company_name_key" ON "vehicle_types"("company_id", "name");

-- CreateIndex
CREATE INDEX "vehicle_types_company_status_idx" ON "vehicle_types"("company_id", "status");

-- AlterTable
ALTER TABLE "delivery_receipts" ADD COLUMN "vehicle_type_id" BIGINT,
ADD COLUMN "vehicle_type_snapshot" VARCHAR(150);

-- CreateIndex
CREATE INDEX "delivery_receipts_vehicle_type_id_idx" ON "delivery_receipts"("vehicle_type_id");

-- AddForeignKey
ALTER TABLE "delivery_receipts" ADD CONSTRAINT "delivery_receipts_vehicle_type_id_fkey" FOREIGN KEY ("vehicle_type_id") REFERENCES "vehicle_types"("id") ON DELETE SET NULL ON UPDATE CASCADE;
