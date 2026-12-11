-- NEO terminology rename: saved module system sidebars and module display names.
-- Schema is unchanged. Only stored sidebar keys and labels and module names are rewritten.

-- Sidebar keys. A row is skipped when its system already has the new key (unique systemId + key).
WITH key_map(old_key, new_key) AS (
  VALUES
    ('financial-maintenance', 'financial-setup'),
    ('financial-maintenance-charts-of-accounts', 'financial-setup-chart-of-accounts'),
    ('financial-maintenance-bank-masterfile', 'financial-setup-bank-accounts'),
    ('financial-maintenance-disbursement-type', 'financial-setup-disbursement-types'),
    ('financial-maintenance-collection-type', 'financial-setup-collection-types'),
    ('financial-maintenance-services-maintenance', 'financial-setup-services'),
    ('financial-maintenance-credit-debit-maintenance', 'financial-setup-credit-debit-types'),
    ('financial-maintenance-cash-advance-type', 'financial-setup-cash-advance-types'),
    ('financial-maintenance-fund-maintenance', 'financial-setup-funds'),
    ('financial-maintenance-payment-type', 'financial-setup-payment-methods'),
    ('financial-maintenance-discount-maintenance', 'financial-setup-discounts'),
    ('financial-maintenance-terms-maintenance', 'financial-setup-payment-terms'),
    ('financial-maintenance-responsibility-center', 'financial-setup-responsibility-centers'),
    ('party-management', 'parties'),
    ('others', 'other-transactions'),
    ('reports', 'reports-and-analytics')
),
all_map AS (
  SELECT s.id, m.new_key
  FROM "module_system_sidebar" s
  JOIN key_map m ON m.old_key = s."key"
  UNION ALL
  SELECT s.id, regexp_replace(s."key", '^cash-(receipt|disbursement)', 'cash-\1s')
  FROM "module_system_sidebar" s
  WHERE s."key" ~ '^cash-(receipt|disbursement)($|-)'
)
UPDATE "module_system_sidebar" s
SET "key" = a.new_key, "updated_at" = NOW()
FROM all_map a
WHERE s.id = a.id
  AND NOT EXISTS (
    SELECT 1 FROM "module_system_sidebar" t WHERE t."system_id" = s."system_id" AND t."key" = a.new_key
  );

-- Sidebar labels.
UPDATE "module_system_sidebar"
SET "label" = CASE "label"
    WHEN 'Financial Maintenance' THEN 'Financial Setup'
    WHEN 'Party Management' THEN 'Parties'
    WHEN 'Cash Receipt' THEN 'Cash Receipts'
    WHEN 'Cash Disbursement' THEN 'Cash Disbursements'
    WHEN 'Others' THEN 'Other Transactions'
    WHEN 'Reports' THEN 'Reports & Analytics'
    WHEN 'Bank Masterfile' THEN 'Bank Accounts'
    WHEN 'Disbursement Type Maintenance' THEN 'Disbursement Types'
    WHEN 'Collection Type Maintenance' THEN 'Collection Types'
    WHEN 'Services Maintenance' THEN 'Services'
    WHEN 'Credit & Debit Maintenance' THEN 'Credit & Debit Types'
    WHEN 'Cash Advance Type Maintenance' THEN 'Cash Advance Types'
    WHEN 'Fund Maintenance' THEN 'Funds'
    WHEN 'Payment Type' THEN 'Payment Methods'
    WHEN 'Discount Maintenance' THEN 'Discounts'
    WHEN 'Terms Maintenance' THEN 'Payment Terms'
    WHEN 'Responsibility Center' THEN 'Responsibility Centers'
  END,
  "updated_at" = NOW()
WHERE "label" IN (
  'Financial Maintenance', 'Party Management', 'Cash Receipt', 'Cash Disbursement', 'Others', 'Reports',
  'Bank Masterfile', 'Disbursement Type Maintenance', 'Collection Type Maintenance', 'Services Maintenance',
  'Credit & Debit Maintenance', 'Cash Advance Type Maintenance', 'Fund Maintenance', 'Payment Type',
  'Discount Maintenance', 'Terms Maintenance', 'Responsibility Center'
);

-- Module display names (codes unchanged).
UPDATE "modules" m
SET "name" = v.name, "updated_at" = NOW()
FROM (
  VALUES
    ('BM', 'Bank Accounts'),
    ('DTM', 'Disbursement Types'),
    ('CTM', 'Collection Types'),
    ('SM', 'Services'),
    ('CDM', 'Credit & Debit Types'),
    ('CATM', 'Cash Advance Types'),
    ('FUND', 'Funds'),
    ('PT', 'Payment Methods'),
    ('DSM', 'Discounts'),
    ('TM', 'Payment Terms'),
    ('RC', 'Responsibility Centers'),
    ('PM', 'Parties')
) AS v(code, name)
WHERE m."code" = v.code;
