ALTER TABLE "purchase_order"
ADD COLUMN "delivery_address" VARCHAR(500),
ADD COLUMN "delivery_location" VARCHAR(255),
ADD COLUMN "partial_delivery" BOOLEAN NOT NULL DEFAULT false;
