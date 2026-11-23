-- Sales CWT is withheld by the customer and is an asset (1010104008 Creditable Withholding Tax under receivables),
-- not the liability 2010002001. Repoint the Tax Maintenance CWT role only where it still uses the seeded liability.
UPDATE "company_account_mappings" AS m
SET "chart_account_id" = asset."id",
    "updated_at" = NOW()
FROM "chart_accounts" AS liability, "chart_accounts" AS asset
WHERE m."module_code" = 'TXM'
  AND m."account_role" = 'CREDITABLE_WITHHOLDING_TAX_ACCOUNT'
  AND liability."id" = m."chart_account_id"
  AND liability."account_code" = '2010002001'
  AND asset."company_id" = m."company_id"
  AND asset."account_code" = '1010104008'
  AND asset."deleted_at" IS NULL;

-- Move the system group tag so Tax Maintenance account pickers offer the receivable account.
UPDATE "chart_accounts" AS asset
SET "account_group" = COALESCE(asset."account_group", '[]'::jsonb) || '["Tax Creditable Withholding Tax Account"]'::jsonb,
    "updated_at" = NOW()
FROM "company_account_mappings" AS m
WHERE m."module_code" = 'TXM'
  AND m."account_role" = 'CREDITABLE_WITHHOLDING_TAX_ACCOUNT'
  AND m."chart_account_id" = asset."id"
  AND asset."account_code" = '1010104008'
  AND NOT COALESCE(asset."account_group", '[]'::jsonb) ? 'Tax Creditable Withholding Tax Account';

UPDATE "chart_accounts" AS liability
SET "account_group" = NULLIF(
      (SELECT COALESCE(jsonb_agg(tag), '[]'::jsonb)
       FROM jsonb_array_elements_text(liability."account_group") AS tag
       WHERE tag <> 'Tax Creditable Withholding Tax Account'),
      '[]'::jsonb),
    "updated_at" = NOW()
WHERE liability."account_code" = '2010002001'
  AND jsonb_typeof(liability."account_group") = 'array'
  AND liability."account_group" ? 'Tax Creditable Withholding Tax Account'
  AND EXISTS (
    SELECT 1
    FROM "company_account_mappings" AS m
    JOIN "chart_accounts" AS asset ON asset."id" = m."chart_account_id"
    WHERE m."company_id" = liability."company_id"
      AND m."module_code" = 'TXM'
      AND m."account_role" = 'CREDITABLE_WITHHOLDING_TAX_ACCOUNT'
      AND asset."account_code" = '1010104008'
  );
