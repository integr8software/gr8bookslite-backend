-- Requests for Payment always allow partial payment; the Payment Method alone decides CV/DV.
ALTER TABLE "requests_for_payment" DROP COLUMN "allow_partial_payments";
