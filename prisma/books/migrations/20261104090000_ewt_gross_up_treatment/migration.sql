-- Rename persisted EWT treatment values before deploying the strict API contract.
UPDATE "cash_voucher_details" SET "atc_treatment" = 'Gross Up' WHERE "atc_treatment" = 'Top Up';
UPDATE "disbursement_voucher_details" SET "atc_treatment" = 'Gross Up' WHERE "atc_treatment" = 'Top Up';
UPDATE "petty_cash_voucher_details" SET "atc_treatment" = 'Gross Up' WHERE "atc_treatment" = 'Top Up';
UPDATE "petty_cash_replenishment_details" SET "atc_treatment" = 'Gross Up' WHERE "atc_treatment" = 'Top Up';
UPDATE "revolving_fund_details" SET "atc_treatment" = 'Gross Up' WHERE "atc_treatment" = 'Top Up';
UPDATE "revolving_fund_replenishment_details" SET "atc_treatment" = 'Gross Up' WHERE "atc_treatment" = 'Top Up';
UPDATE "request_for_payment_details" SET "atc_treatment" = 'Gross Up' WHERE "atc_treatment" = 'Top Up';
UPDATE "accounts_payable_voucher_details" SET "atc_treatment" = 'Gross Up' WHERE "atc_treatment" = 'Top Up';
UPDATE "parties" SET "default_tax_treatment" = 'Gross Up' WHERE "default_tax_treatment" = 'Top Up';

-- Journal Voucher stores its detail-entry treatment in the source details JSON.
-- Update only the treatment property and preserve array order and other content.
UPDATE "journal_vouchers" AS voucher
SET "source_details" = (
  SELECT jsonb_agg(
    CASE WHEN detail->>'atcTreatment' = 'Top Up'
      THEN jsonb_set(detail, '{atcTreatment}', '"Gross Up"'::jsonb)
      ELSE detail
    END ORDER BY position
  )
  FROM jsonb_array_elements(voucher."source_details") WITH ORDINALITY AS entries(detail, position)
)
WHERE voucher."source_details" @> '[{"atcTreatment":"Top Up"}]'::jsonb;
