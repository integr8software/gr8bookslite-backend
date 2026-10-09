ALTER TABLE "requests_for_payment"
  ADD COLUMN "term_id" BIGINT,
  ADD COLUMN "term_name_snapshot" VARCHAR(255),
  ADD COLUMN "payment_type_id" BIGINT,
  ADD COLUMN "payment_type_name_snapshot" VARCHAR(255);

UPDATE "requests_for_payment" AS rfp
SET "payment_type_id" = (
      SELECT payment_type."id"
      FROM "payment_types" AS payment_type
      WHERE payment_type."company_id" = rfp."company_id"
        AND LOWER(payment_type."name") = LOWER(rfp."payment_method")
      ORDER BY payment_type."id"
      LIMIT 1
    ),
    "payment_type_name_snapshot" = rfp."payment_method";

ALTER TABLE "requests_for_payment" DROP COLUMN "payment_method";
