-- Cash becomes a Payment Type classification instead of a hard-coded "Cash" option (RFP, CV, DV).
-- Postgres requires a new enum value to be committed before it is used, so the value is added in
-- its own migration; 20261126090100_request_for_payment_payment_flow seeds and relinks the data.

-- AlterEnum
ALTER TYPE "PaymentTypeClassification" ADD VALUE IF NOT EXISTS 'CASH' BEFORE 'BANK_TRANSFER';
