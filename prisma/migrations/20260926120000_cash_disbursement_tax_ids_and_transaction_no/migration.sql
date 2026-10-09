-- Rename the transaction identifiers without changing their values.
ALTER TABLE "cash_advances" RENAME COLUMN "trans_no" TO "transaction_no";
ALTER TABLE "advances_to_suppliers" RENAME COLUMN "trans_no" TO "transaction_no";
ALTER TABLE "cash_vouchers" RENAME COLUMN "voucher_no" TO "transaction_no";
ALTER TABLE "disbursement_vouchers" RENAME COLUMN "voucher_no" TO "transaction_no";

ALTER INDEX "cash_advances_company_trans_no_key" RENAME TO "cash_advances_company_transaction_no_key";
ALTER INDEX "advances_to_suppliers_company_trans_no_key" RENAME TO "advances_to_suppliers_company_transaction_no_key";
ALTER INDEX "cash_vouchers_company_voucher_no_key" RENAME TO "cash_vouchers_company_transaction_no_key";
ALTER INDEX "disbursement_vouchers_company_voucher_no_key" RENAME TO "disbursement_vouchers_company_transaction_no_key";

ALTER TABLE "cash_advances"
  ADD COLUMN "responsibility_center_id" BIGINT,
  ADD COLUMN "responsibility_center_snapshot" VARCHAR(150),
  ADD COLUMN "responsibility_center_code_snapshot" VARCHAR(80),
  ADD COLUMN "project_id" BIGINT;
UPDATE "cash_advances" SET
  "responsibility_center_snapshot" = LEFT("cost_center_snapshot", 150),
  "responsibility_center_code_snapshot" = "cost_center_code_snapshot";
UPDATE "cash_advances" a SET "responsibility_center_id" = r.id
FROM "responsibility_centers" r
WHERE r.company_id = a.company_id AND r.deleted_at IS NULL
  AND (r.code = a.responsibility_center_code_snapshot OR (a.responsibility_center_code_snapshot IS NULL AND r.name = a.responsibility_center_snapshot));
UPDATE "cash_advances" a SET "project_id" = p.id
FROM "project_maintenance" p
WHERE p.company_id = a.company_id AND p.deleted_at IS NULL
  AND (p.project_code = a.project_code_snapshot OR (a.project_code_snapshot IS NULL AND p.project_name = a.project_name_snapshot));
ALTER TABLE "cash_advances"
  DROP COLUMN "reference_no",
  DROP COLUMN "address_snapshot",
  DROP COLUMN "contact_person_snapshot",
  DROP COLUMN "contact_no_snapshot",
  DROP COLUMN "cost_center_snapshot",
  DROP COLUMN "cost_center_code_snapshot",
  DROP COLUMN "term_id";
CREATE INDEX "cash_advances_responsibility_center_id_idx" ON "cash_advances"("responsibility_center_id");
CREATE INDEX "cash_advances_project_id_idx" ON "cash_advances"("project_id");
ALTER TABLE "cash_advances" ADD CONSTRAINT "cash_advances_responsibility_center_id_fkey" FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "cash_advances" ADD CONSTRAINT "cash_advances_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project_maintenance"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "cash_advances_branch_unit_id_idx" ON "cash_advances"("branch_unit_id");
ALTER TABLE "cash_advances" ADD CONSTRAINT "cash_advances_branch_unit_id_fkey" FOREIGN KEY ("branch_unit_id") REFERENCES "company_units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "advances_to_suppliers"
  ADD COLUMN "responsibility_center_id" BIGINT,
  ADD COLUMN "project_id" BIGINT;
UPDATE "advances_to_suppliers" a SET "responsibility_center_id" = r.id
FROM "responsibility_centers" r
WHERE r.company_id = a.company_id AND r.deleted_at IS NULL
  AND (r.code = a.responsibility_center_code_snapshot OR (a.responsibility_center_code_snapshot IS NULL AND r.name = a.responsibility_center_snapshot));
UPDATE "advances_to_suppliers" a SET "project_id" = p.id
FROM "project_maintenance" p
WHERE p.company_id = a.company_id AND p.deleted_at IS NULL
  AND (p.project_code = a.project_code_snapshot OR (a.project_code_snapshot IS NULL AND p.project_name = a.project_name_snapshot));
CREATE INDEX "advances_to_suppliers_responsibility_center_id_idx" ON "advances_to_suppliers"("responsibility_center_id");
CREATE INDEX "advances_to_suppliers_project_id_idx" ON "advances_to_suppliers"("project_id");
ALTER TABLE "advances_to_suppliers" ADD CONSTRAINT "advances_to_suppliers_responsibility_center_id_fkey" FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "advances_to_suppliers" ADD CONSTRAINT "advances_to_suppliers_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "project_maintenance"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "advances_to_suppliers_branch_unit_id_idx" ON "advances_to_suppliers"("branch_unit_id");
ALTER TABLE "advances_to_suppliers" ADD CONSTRAINT "advances_to_suppliers_branch_unit_id_fkey" FOREIGN KEY ("branch_unit_id") REFERENCES "company_units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Existing tax strings are resolved before any old tax column is removed.
-- Refuse to guess when a code matches multiple Tax records or no Tax record.
DO $$
DECLARE
  detail_table text;
  vat_lookup text;
  unmatched_count bigint;
BEGIN
  FOREACH detail_table IN ARRAY ARRAY[
    'cash_voucher_details',
    'disbursement_voucher_details',
    'petty_cash_voucher_details',
    'petty_cash_replenishment_details',
    'revolving_fund_details',
    'revolving_fund_replenishment_details'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ADD COLUMN vat_type_id INTEGER, ADD COLUMN ewt_id INTEGER', detail_table);
    vat_lookup := CASE WHEN detail_table IN ('cash_voucher_details', 'disbursement_voucher_details')
      THEN 'COALESCE(NULLIF(BTRIM(d.vat_code), ''''), NULLIF(BTRIM(d.vat_type), ''''))'
      ELSE 'NULLIF(BTRIM(d.vat_type), '''')' END;

    EXECUTE format(
      'SELECT count(*) FROM %I d WHERE %s IS NOT NULL AND (SELECT count(*) FROM taxes t WHERE upper(t.tax_type) = ''INPUT VAT'' AND (upper(t.tax_code) = upper(%s) OR upper(COALESCE(t.tax_alias, '''')) = upper(%s) OR upper(t.tax_description) = upper(%s))) <> 1',
      detail_table, vat_lookup, vat_lookup, vat_lookup, vat_lookup
    ) INTO unmatched_count;
    IF unmatched_count > 0 THEN
      RAISE EXCEPTION '% contains % VAT values that cannot be uniquely matched to taxes.id', detail_table, unmatched_count;
    END IF;

    EXECUTE format(
      'UPDATE %I d SET vat_type_id = (SELECT t.id FROM taxes t WHERE upper(t.tax_type) = ''INPUT VAT'' AND (upper(t.tax_code) = upper(%s) OR upper(COALESCE(t.tax_alias, '''')) = upper(%s) OR upper(t.tax_description) = upper(%s))) WHERE %s IS NOT NULL',
      detail_table, vat_lookup, vat_lookup, vat_lookup, vat_lookup
    );

    EXECUTE format(
      'SELECT count(*) FROM %I d WHERE NULLIF(BTRIM(d.ewt_code), '''') IS NOT NULL AND (SELECT count(*) FROM taxes t WHERE upper(t.tax_type) IN (''EWT'', ''CWT'') AND (upper(t.tax_code) = upper(d.ewt_code) OR upper(COALESCE(t.official_atc_code, '''')) = upper(d.ewt_code) OR upper(COALESCE(t.atc, '''')) = upper(d.ewt_code))) <> 1',
      detail_table
    ) INTO unmatched_count;
    IF unmatched_count > 0 THEN
      RAISE EXCEPTION '% contains % EWT/CWT values that cannot be uniquely matched to taxes.id', detail_table, unmatched_count;
    END IF;

    EXECUTE format(
      'UPDATE %I d SET ewt_id = (SELECT t.id FROM taxes t WHERE upper(t.tax_type) IN (''EWT'', ''CWT'') AND (upper(t.tax_code) = upper(d.ewt_code) OR upper(COALESCE(t.official_atc_code, '''')) = upper(d.ewt_code) OR upper(COALESCE(t.atc, '''')) = upper(d.ewt_code))) WHERE NULLIF(BTRIM(d.ewt_code), '''') IS NOT NULL',
      detail_table
    );

    EXECUTE format('ALTER TABLE %I DROP COLUMN vat_type, DROP COLUMN ewt_code', detail_table);
    IF detail_table IN ('cash_voucher_details', 'disbursement_voucher_details') THEN
      EXECUTE format('ALTER TABLE %I DROP COLUMN vat_code', detail_table);
    END IF;
    EXECUTE format('CREATE INDEX %I ON %I (vat_type_id)', detail_table || '_vat_type_id_idx', detail_table);
    EXECUTE format('CREATE INDEX %I ON %I (ewt_id)', detail_table || '_ewt_id_idx', detail_table);
    EXECUTE format(
      'ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY (vat_type_id) REFERENCES taxes(id) ON DELETE SET NULL ON UPDATE CASCADE',
      detail_table, detail_table || '_vat_type_id_fkey'
    );
    EXECUTE format(
      'ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY (ewt_id) REFERENCES taxes(id) ON DELETE SET NULL ON UPDATE CASCADE',
      detail_table, detail_table || '_ewt_id_fkey'
    );
  END LOOP;
END $$;
