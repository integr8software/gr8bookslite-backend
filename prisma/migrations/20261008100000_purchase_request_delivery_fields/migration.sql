ALTER TABLE "purchase_request"
ADD COLUMN "delivery_address" VARCHAR(500),
ADD COLUMN "delivery_location" VARCHAR(255),
ADD COLUMN "partial_delivery" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "vat_inclusive" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "purchase_request_entries"
ADD COLUMN "vat_inclusive" BOOLEAN NOT NULL DEFAULT false;
