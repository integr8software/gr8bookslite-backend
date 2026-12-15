-- Bank exchange rates need more than 2 decimals (e.g. 0.017800); 2 decimals rounded them on save.
ALTER TABLE "bank_accounts" ALTER COLUMN "currency_exchange_rate" TYPE DECIMAL(18,6);
