ALTER TABLE "transaction_number_sequences"
ADD COLUMN "temporary_current_number" INTEGER NOT NULL DEFAULT 1;

UPDATE "transaction_number_sequences"
SET "temporary_current_number" = "starting_number";
