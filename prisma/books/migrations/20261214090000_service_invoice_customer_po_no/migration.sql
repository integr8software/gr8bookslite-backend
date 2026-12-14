-- The customer's own purchase order number on a Service Invoice.
ALTER TABLE "service_invoices" ADD COLUMN "customer_po_no" VARCHAR(120);
