ALTER TABLE "petty_cash_count_sheets"
ADD COLUMN "fund_type" VARCHAR(20) NOT NULL DEFAULT 'PETTY_CASH';

ALTER TABLE "petty_cash_count_sheets"
ADD CONSTRAINT "petty_cash_count_sheets_fund_type_check"
CHECK ("fund_type" IN ('PETTY_CASH', 'REVOLVING_FUND'));
