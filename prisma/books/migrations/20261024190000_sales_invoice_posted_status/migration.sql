UPDATE "sales_invoices"
SET "status" = 'Posted',
    "form_values" = CASE
      WHEN "form_values"->>'status' = 'Approved'
        THEN jsonb_set("form_values", '{status}', '"Posted"'::jsonb)
      ELSE "form_values"
    END
WHERE "status" = 'Approved';
