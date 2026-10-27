ALTER TABLE "request_for_payment_details"
  ADD COLUMN "source_module" VARCHAR(20),
  ADD COLUMN "source_record_id" BIGINT,
  ADD COLUMN "source_detail_id" BIGINT,
  ADD COLUMN "source_transaction_no_snapshot" VARCHAR(80),
  ADD COLUMN "source_party_code_snapshot" VARCHAR(80),
  ADD COLUMN "source_party_name_snapshot" VARCHAR(255),
  ADD COLUMN "source_currency_code_snapshot" VARCHAR(10),
  ADD COLUMN "source_amount_snapshot" DECIMAL(18,2);

CREATE INDEX "request_for_payment_details_source_record_idx"
  ON "request_for_payment_details"("company_id", "source_module", "source_record_id");

ALTER TABLE "request_for_payment_details"
  ADD CONSTRAINT "request_for_payment_details_source_identity_check"
  CHECK (
    ("source_module" IS NULL AND "source_record_id" IS NULL AND "source_detail_id" IS NULL)
    OR
    ("source_module" IN ('PO', 'APV') AND "source_record_id" IS NOT NULL AND "source_detail_id" IS NOT NULL
      AND "source_transaction_no_snapshot" IS NOT NULL AND "source_party_code_snapshot" IS NOT NULL
      AND "source_party_name_snapshot" IS NOT NULL AND "source_currency_code_snapshot" IS NOT NULL
      AND "source_amount_snapshot" > 0)
  );

CREATE UNIQUE INDEX "request_for_payment_details_unique_source_line_idx"
  ON "request_for_payment_details"("request_for_payment_id", "source_module", "source_detail_id");
