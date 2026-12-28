-- Optional service period covered by a Service Invoice.
ALTER TABLE "service_invoices"
  ADD COLUMN "date_from" DATE,
  ADD COLUMN "date_to" DATE;
