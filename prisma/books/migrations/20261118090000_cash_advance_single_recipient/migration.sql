-- Cash Advance becomes one record per advance recipient: cash_advance_details is removed and
-- its per-employee columns move onto cash_advances (with a separate requestor).
-- Development data reset: every existing Cash Advance and the documents linked to it are deleted.
-- Development cutover: stop application writes before deploying this migration.
-- When transactions exist, opt in on the migration connection with:
-- Add ?options=-c%20gr8books.allow_development_ca_cleanup%3Don to POSTGRES_URL.
-- For psql, PGOPTIONS="-c gr8books.allow_development_ca_cleanup=on" also works.
-- All discovery and deletion is company-scoped. Core audit history and sequences remain.
BEGIN;
LOCK TABLE cash_advances, cash_advance_details, cash_vouchers, disbursement_vouchers,
  journal_vouchers, official_receipts, collection_receipts, acknowledgement_receipts,
  cash_advance_settlement_documents, cash_advance_release_confirmations,
  cash_voucher_source_allocations, disbursement_voucher_source_allocations,
  cash_voucher_details, disbursement_voucher_details, journal_voucher_details,
  official_receipt_details, collection_receipt_details, acknowledgement_receipt_details,
  approval_transactions, journal_entry_header, journal_entry_detail IN ACCESS EXCLUSIVE MODE;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM cash_advances)
     AND current_setting('gr8books.allow_development_ca_cleanup', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'Development Cash Advance cleanup requires PGOPTIONS=-c gr8books.allow_development_ca_cleanup=on (psql) or the equivalent connection URL options (Prisma). No records were deleted.';
  END IF;
END $$;

CREATE TEMP TABLE _ca_reset_ca ON COMMIT DROP AS SELECT * FROM cash_advances;
CREATE TEMP TABLE _ca_reset_details ON COMMIT DROP AS SELECT * FROM cash_advance_details;
CREATE TEMP TABLE _ca_reset_docs (
  company_id INT, branch_unit_id INT, kind TEXT, id BIGINT, number TEXT, temporary_number TEXT,
  PRIMARY KEY (company_id, kind, id)
) ON COMMIT DROP;
INSERT INTO _ca_reset_docs SELECT company_id, branch_unit_id, 'CA', id, transaction_no, temporary_transaction_no FROM _ca_reset_ca;

CREATE TEMP VIEW _ca_reset_vouchers AS
  SELECT 'CV'::text kind, id, company_id, branch_unit_id, transaction_no, temporary_transaction_no,
    reference_module, reference_id, reference_no_snapshot, voucher_reference_no_snapshot FROM cash_vouchers
  UNION ALL SELECT 'DV', id, company_id, branch_unit_id, transaction_no, temporary_transaction_no,
    reference_module, reference_id, reference_no_snapshot, voucher_reference_no_snapshot FROM disbursement_vouchers;
CREATE TEMP VIEW _ca_reset_lines AS
  SELECT 'CV'::text kind, id, cv_id document_id, company_id, reference_id, debit, credit, gross_amount, net_payable_amount FROM cash_voucher_details
  UNION ALL SELECT 'DV', id, dv_id, company_id, reference_id, debit, credit, gross_amount, net_payable_amount FROM disbursement_voucher_details;
CREATE TEMP VIEW _ca_reset_allocations AS
  SELECT 'CV'::text kind, cash_voucher_detail_id detail_id, cash_advance_detail_id ca_detail_id,
    accounts_payable_voucher_detail_id apv_detail_id FROM cash_voucher_source_allocations
  UNION ALL SELECT 'DV', disbursement_voucher_detail_id, cash_advance_detail_id,
    accounts_payable_voucher_detail_id FROM disbursement_voucher_source_allocations;
CREATE TEMP VIEW _ca_reset_receipts AS
  SELECT 'AR'::text kind, id, company_id, branch_unit_id, transaction_no, temporary_id, reference_no, party_id, receivable_account_id FROM acknowledgement_receipts
  UNION ALL SELECT 'CR', id, company_id, branch_unit_id, transaction_no, temporary_id, reference_no, party_id, receivable_account_id FROM collection_receipts
  UNION ALL SELECT 'OR', id, company_id, branch_unit_id, transaction_no, temporary_id, reference_no, party_id, receivable_account_id FROM official_receipts;
CREATE TEMP VIEW _ca_reset_receipt_lines AS
  SELECT 'AR'::text kind, acknowledgement_receipt_id document_id, company_id, reference_no FROM acknowledgement_receipt_details
  UNION ALL SELECT 'CR', collection_receipt_id, company_id, reference_no FROM collection_receipt_details
  UNION ALL SELECT 'OR', official_receipt_id, company_id, reference_no FROM official_receipt_details;
-- Normalized source rows and unsaved draft JSON both reserve release sources.
CREATE TEMP VIEW _ca_reset_jv_sources AS
  SELECT jv_id, company_id, branch_unit_id, source, voucher_no FROM journal_voucher_details
  UNION ALL SELECT j.id, j.company_id, j.branch_unit_id, line->>'source', line->>'voucherNo'
  FROM journal_vouchers j CROSS JOIN LATERAL jsonb_array_elements(
    CASE WHEN jsonb_typeof(j.draft_lines::jsonb) = 'array' THEN j.draft_lines::jsonb ELSE '[]'::jsonb END
  ) line;

-- Include explicitly linked documents regardless of their current status.
INSERT INTO _ca_reset_docs
SELECT v.company_id, v.branch_unit_id, v.kind, v.id, v.transaction_no, v.temporary_transaction_no
FROM _ca_reset_vouchers v WHERE
  EXISTS (SELECT 1 FROM cash_advance_settlement_documents s JOIN _ca_reset_ca c ON c.id=s.cash_advance_id AND c.company_id=s.company_id
    WHERE s.company_id=v.company_id AND s.document_type=v.kind AND s.document_id=v.id)
  OR EXISTS (SELECT 1 FROM cash_advance_release_confirmations s JOIN _ca_reset_ca c ON c.id=s.cash_advance_id AND c.company_id=s.company_id
    WHERE s.company_id=v.company_id AND s.document_type=v.kind AND s.document_id=v.id)
  OR EXISTS (SELECT 1 FROM _ca_reset_lines l JOIN _ca_reset_allocations a ON a.kind=l.kind AND a.detail_id=l.id
    JOIN _ca_reset_details d ON d.id=a.ca_detail_id AND d.company_id=l.company_id
    WHERE l.kind=v.kind AND l.document_id=v.id AND l.company_id=v.company_id)
  OR (v.reference_module='Employee Advance' AND EXISTS (SELECT 1 FROM _ca_reset_ca c
    WHERE c.company_id=v.company_id AND c.branch_unit_id IS NOT DISTINCT FROM v.branch_unit_id AND (c.id=v.reference_id OR btrim(v.voucher_reference_no_snapshot) IN (c.transaction_no,'CA:'||c.transaction_no) OR btrim(v.reference_no_snapshot) IN (c.transaction_no,'CA:'||c.transaction_no))))
  OR EXISTS (SELECT 1 FROM _ca_reset_lines l JOIN _ca_reset_ca c ON c.company_id=l.company_id
    WHERE l.kind=v.kind AND l.document_id=v.id AND l.company_id=v.company_id
      AND c.branch_unit_id IS NOT DISTINCT FROM v.branch_unit_id AND btrim(l.reference_id)='CA:'||c.transaction_no)
  OR EXISTS (SELECT 1 FROM _ca_reset_lines l JOIN _ca_reset_details d ON d.company_id=l.company_id
    WHERE l.kind=v.kind AND l.document_id=v.id AND l.company_id=v.company_id AND btrim(l.reference_id)='CA-DETAIL:'||d.id::text)
ON CONFLICT DO NOTHING;

INSERT INTO _ca_reset_docs
SELECT r.company_id, r.branch_unit_id, r.kind, r.id, r.transaction_no, r.temporary_id
FROM _ca_reset_receipts r WHERE
  EXISTS (SELECT 1 FROM cash_advance_settlement_documents s JOIN _ca_reset_ca c ON c.id=s.cash_advance_id AND c.company_id=s.company_id
    WHERE s.company_id=r.company_id AND s.document_type=r.kind AND s.document_id=r.id)
  OR EXISTS (SELECT 1 FROM _ca_reset_ca c JOIN _ca_reset_details d ON d.cash_advance_id=c.id
    WHERE c.company_id=r.company_id AND c.branch_unit_id IS NOT DISTINCT FROM r.branch_unit_id
      AND c.party_id=r.party_id AND d.disbursement_account_id=r.receivable_account_id
      AND btrim(r.reference_no) IN (c.transaction_no, 'CA:'||c.transaction_no))
ON CONFLICT DO NOTHING;

-- Follow release -> liquidation JV -> reimbursement, including unposted drafts.
DO $$ DECLARE inserted INT; affected INT; BEGIN
  LOOP
    INSERT INTO _ca_reset_docs
    SELECT j.company_id, j.branch_unit_id, 'JV', j.id, j.transaction_no, j.temporary_id FROM journal_vouchers j
    WHERE EXISTS (SELECT 1 FROM _ca_reset_docs d WHERE d.company_id=j.company_id
      AND d.branch_unit_id IS NOT DISTINCT FROM j.branch_unit_id
      AND ((d.kind='CV' AND d.id=j.cv_id) OR (d.kind='DV' AND d.id=j.dv_id)))
      OR EXISTS (SELECT 1 FROM _ca_reset_jv_sources l JOIN _ca_reset_docs d ON d.company_id=l.company_id
        AND d.kind=l.source AND lower(d.number)=lower(btrim(l.voucher_no))
        AND d.branch_unit_id IS NOT DISTINCT FROM j.branch_unit_id
        WHERE l.jv_id=j.id AND l.company_id=j.company_id AND l.source IN ('CV','DV'))
    ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS inserted = ROW_COUNT;
    INSERT INTO _ca_reset_docs
    SELECT v.company_id, v.branch_unit_id, v.kind, v.id, v.transaction_no, v.temporary_transaction_no
    FROM _ca_reset_vouchers v WHERE v.reference_module='Cash Advance Reimbursement'
      AND (EXISTS (SELECT 1 FROM _ca_reset_docs j WHERE j.company_id=v.company_id AND j.kind='JV'
        AND j.branch_unit_id IS NOT DISTINCT FROM v.branch_unit_id
        AND (btrim(v.voucher_reference_no_snapshot)='JV:'||j.number OR j.id=v.reference_id))
        OR EXISTS (SELECT 1 FROM _ca_reset_ca c WHERE c.company_id=v.company_id
          AND c.branch_unit_id IS NOT DISTINCT FROM v.branch_unit_id
          AND btrim(v.voucher_reference_no_snapshot) IN (c.transaction_no,'CA:'||c.transaction_no)))
    ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS affected = ROW_COUNT;
    EXIT WHEN inserted + affected = 0;
  END LOOP;
END $$;

-- Validate the entire deletion set before touching persistent rows.
DO $$ DECLARE problem TEXT; BEGIN
  SELECT string_agg(d.kind||':'||d.number, ', ') INTO problem FROM _ca_reset_docs d
    JOIN journal_entry_header j ON j.company_id=d.company_id AND j.reference_type=d.kind AND j.reference_id=d.id
    WHERE j.branch_unit_id IS DISTINCT FROM d.branch_unit_id;
  IF problem IS NOT NULL THEN RAISE EXCEPTION 'Ambiguous journal branches require review: %', problem; END IF;

  SELECT string_agg('JV:'||j.transaction_no, ', ') INTO problem FROM journal_vouchers j
    JOIN _ca_reset_docs d ON (d.kind='CV' AND d.id=j.cv_id) OR (d.kind='DV' AND d.id=j.dv_id)
    WHERE d.company_id<>j.company_id OR d.branch_unit_id IS DISTINCT FROM j.branch_unit_id;
  IF problem IS NOT NULL THEN RAISE EXCEPTION 'Ambiguous liquidation company or branch requires review: %', problem; END IF;

  SELECT string_agg(kind||':'||number, ', ') INTO problem FROM _ca_reset_docs d
  WHERE d.kind IN ('CV','DV') AND (
    EXISTS (SELECT 1 FROM _ca_reset_lines l JOIN _ca_reset_allocations a ON a.kind=l.kind AND a.detail_id=l.id
      WHERE l.kind=d.kind AND l.document_id=d.id AND l.company_id=d.company_id AND a.apv_detail_id IS NOT NULL)
    OR EXISTS (SELECT 1 FROM _ca_reset_lines l WHERE l.kind=d.kind AND l.document_id=d.id AND l.company_id=d.company_id
      AND (l.debit>0 OR l.gross_amount>0 OR l.net_payable_amount>0) AND NOT (l.credit>0 AND l.debit<=0)
      AND NOT EXISTS (SELECT 1 FROM _ca_reset_allocations a JOIN _ca_reset_details c ON c.id=a.ca_detail_id AND c.company_id=l.company_id WHERE a.kind=l.kind AND a.detail_id=l.id)
      AND NOT EXISTS (SELECT 1 FROM _ca_reset_docs c WHERE c.company_id=d.company_id
        AND c.branch_unit_id IS NOT DISTINCT FROM d.branch_unit_id AND c.kind IN ('CA','JV')
        AND btrim(l.reference_id) IN (c.kind||':'||c.number,c.number))
      AND NOT EXISTS (SELECT 1 FROM _ca_reset_details c WHERE c.company_id=d.company_id AND btrim(l.reference_id)='CA-DETAIL:'||c.id::text))
  );
  IF problem IS NOT NULL THEN RAISE EXCEPTION 'Mixed or ambiguous payment documents require review: %', problem; END IF;

  SELECT string_agg('JV:'||d.number, ', ') INTO problem FROM _ca_reset_docs d WHERE d.kind='JV'
    AND EXISTS (SELECT 1 FROM _ca_reset_jv_sources l WHERE l.jv_id=d.id AND l.company_id=d.company_id
      AND l.source IN ('CV','DV') AND NOT EXISTS (SELECT 1 FROM _ca_reset_docs v
        WHERE v.company_id=d.company_id AND v.branch_unit_id IS NOT DISTINCT FROM d.branch_unit_id
          AND v.kind=l.source AND lower(v.number)=lower(btrim(l.voucher_no))));
  IF problem IS NOT NULL THEN RAISE EXCEPTION 'Mixed liquidation sources require review: %', problem; END IF;

  SELECT string_agg(r.kind||':'||r.transaction_no, ', ') INTO problem FROM _ca_reset_receipts r
    JOIN _ca_reset_docs d ON d.company_id=r.company_id AND d.kind=r.kind AND d.id=r.id
    WHERE NOT EXISTS (SELECT 1 FROM _ca_reset_ca c JOIN _ca_reset_details a ON a.cash_advance_id=c.id WHERE c.company_id=r.company_id
      AND a.disbursement_account_id=r.receivable_account_id
      AND c.branch_unit_id IS NOT DISTINCT FROM r.branch_unit_id AND c.party_id=r.party_id
      AND btrim(r.reference_no) IN (c.transaction_no,'CA:'||c.transaction_no))
    OR EXISTS (SELECT 1 FROM _ca_reset_receipt_lines l WHERE l.company_id=r.company_id AND l.kind=r.kind AND l.document_id=r.id
      AND nullif(btrim(l.reference_no),'') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM _ca_reset_ca c
        WHERE c.company_id=r.company_id AND c.branch_unit_id IS NOT DISTINCT FROM r.branch_unit_id
          AND btrim(l.reference_no) IN (c.transaction_no,'CA:'||c.transaction_no)));
  IF problem IS NOT NULL THEN RAISE EXCEPTION 'Mixed or ambiguous refund receipts require review: %', problem; END IF;

  SELECT string_agg(s.document_type||':'||s.document_id::text, ', ') INTO problem
    FROM cash_advance_settlement_documents s JOIN _ca_reset_ca c ON c.id=s.cash_advance_id AND c.company_id=s.company_id
    WHERE NOT EXISTS (SELECT 1 FROM _ca_reset_docs d WHERE d.company_id=s.company_id AND d.kind=s.document_type AND d.id=s.document_id);
  IF problem IS NOT NULL THEN RAISE EXCEPTION 'Unresolved Cash Advance settlement documents require review: %', problem; END IF;
END $$;

DO $$ DECLARE counts TEXT; BEGIN
  SELECT string_agg(kind||'='||n, ', ' ORDER BY kind) INTO counts
    FROM (SELECT kind, count(*) n FROM _ca_reset_docs GROUP BY kind) totals;
  RAISE NOTICE 'Development Cash Advance cleanup targets: %', coalesce(counts,'none');
END $$;

DELETE FROM approval_transactions a USING _ca_reset_docs d
WHERE a.company_id=d.company_id AND a.module_scope=d.kind AND a.reference_no IN (d.number,d.temporary_number);
DELETE FROM cash_advance_settlement_documents s USING _ca_reset_ca c WHERE s.cash_advance_id=c.id AND s.company_id=c.company_id;
DELETE FROM cash_advance_release_confirmations s USING _ca_reset_ca c WHERE s.cash_advance_id=c.id AND s.company_id=c.company_id;
DELETE FROM journal_entry_header j USING _ca_reset_docs d
WHERE j.company_id=d.company_id AND j.branch_unit_id IS NOT DISTINCT FROM d.branch_unit_id AND j.reference_type=d.kind AND j.reference_id=d.id;
-- Detail and allocation rows cascade from their own document headers only.
DELETE FROM journal_vouchers j USING _ca_reset_docs d WHERE d.kind='JV' AND d.company_id=j.company_id AND d.id=j.id;
DELETE FROM cash_vouchers v USING _ca_reset_docs d WHERE d.kind='CV' AND d.company_id=v.company_id AND d.id=v.id;
DELETE FROM disbursement_vouchers v USING _ca_reset_docs d WHERE d.kind='DV' AND d.company_id=v.company_id AND d.id=v.id;
DELETE FROM acknowledgement_receipts r USING _ca_reset_docs d WHERE d.kind='AR' AND d.company_id=r.company_id AND d.id=r.id;
DELETE FROM collection_receipts r USING _ca_reset_docs d WHERE d.kind='CR' AND d.company_id=r.company_id AND d.id=r.id;
DELETE FROM official_receipts r USING _ca_reset_docs d WHERE d.kind='OR' AND d.company_id=r.company_id AND d.id=r.id;
DELETE FROM cash_advances c USING _ca_reset_ca d WHERE c.company_id=d.company_id AND c.id=d.id;
-- The cleanup views read cash_advance_detail_id; drop them before the schema changes below.
DROP VIEW _ca_reset_jv_sources, _ca_reset_receipt_lines, _ca_reset_receipts,
  _ca_reset_allocations, _ca_reset_lines, _ca_reset_vouchers;

-- Voucher source allocations now point at the Cash Advance itself.
ALTER TABLE "cash_voucher_source_allocations" DROP CONSTRAINT "cash_voucher_source_allocations_exactly_one_source_check";
ALTER TABLE "disbursement_voucher_source_allocations" DROP CONSTRAINT "disbursement_voucher_source_allocations_exactly_one_source_check";
ALTER TABLE "cash_voucher_source_allocations" DROP CONSTRAINT "cash_voucher_source_allocations_ca_detail_fkey";
ALTER TABLE "disbursement_voucher_source_allocations" DROP CONSTRAINT "disbursement_voucher_source_allocations_ca_detail_fkey";
DROP INDEX "cash_voucher_source_allocations_detail_ca_key";
DROP INDEX "cash_voucher_source_allocations_ca_detail_idx";
DROP INDEX "disbursement_voucher_source_allocations_detail_ca_key";
DROP INDEX "disbursement_voucher_source_allocations_ca_detail_idx";
ALTER TABLE "cash_voucher_source_allocations" DROP COLUMN "cash_advance_detail_id", ADD COLUMN "cash_advance_id" BIGINT;
ALTER TABLE "disbursement_voucher_source_allocations" DROP COLUMN "cash_advance_detail_id", ADD COLUMN "cash_advance_id" BIGINT;
ALTER TABLE "cash_voucher_source_allocations" ADD CONSTRAINT "cash_voucher_source_allocations_exactly_one_source_check"
  CHECK (("accounts_payable_voucher_detail_id" IS NOT NULL) <> ("cash_advance_id" IS NOT NULL));
ALTER TABLE "disbursement_voucher_source_allocations" ADD CONSTRAINT "disbursement_voucher_source_allocations_exactly_one_source_check"
  CHECK (("accounts_payable_voucher_detail_id" IS NOT NULL) <> ("cash_advance_id" IS NOT NULL));
CREATE UNIQUE INDEX "cash_voucher_source_allocations_detail_ca_key"
  ON "cash_voucher_source_allocations"("cash_voucher_detail_id", "cash_advance_id");
CREATE INDEX "cash_voucher_source_allocations_ca_idx" ON "cash_voucher_source_allocations"("cash_advance_id");
CREATE UNIQUE INDEX "disbursement_voucher_source_allocations_detail_ca_key"
  ON "disbursement_voucher_source_allocations"("disbursement_voucher_detail_id", "cash_advance_id");
CREATE INDEX "disbursement_voucher_source_allocations_ca_idx" ON "disbursement_voucher_source_allocations"("cash_advance_id");
ALTER TABLE "cash_voucher_source_allocations" ADD CONSTRAINT "cash_voucher_source_allocations_ca_fkey"
  FOREIGN KEY ("cash_advance_id") REFERENCES "cash_advances"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "disbursement_voucher_source_allocations" ADD CONSTRAINT "disbursement_voucher_source_allocations_ca_fkey"
  FOREIGN KEY ("cash_advance_id") REFERENCES "cash_advances"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

DROP TABLE "cash_advance_details";

-- party_id / party_*_snapshot are the advance recipient; the requestor is stored separately.
ALTER TABLE "cash_advances"
  ADD COLUMN "requestor_party_id" BIGINT,
  ADD COLUMN "requestor_code_snapshot" VARCHAR(80),
  ADD COLUMN "requestor_name_snapshot" VARCHAR(255),
  ADD COLUMN "disbursement_type_id" BIGINT,
  ADD COLUMN "disbursement_type_snapshot" VARCHAR(250),
  ADD COLUMN "disbursement_account_id" BIGINT,
  ADD COLUMN "account_code_snapshot" VARCHAR(80) NOT NULL DEFAULT '',
  ADD COLUMN "account_title_snapshot" VARCHAR(255),
  ADD COLUMN "particulars" VARCHAR(500);
CREATE INDEX "cash_advances_requestor_party_id_idx" ON "cash_advances"("requestor_party_id");
CREATE INDEX "cash_advances_disbursement_type_id_idx" ON "cash_advances"("disbursement_type_id");
CREATE INDEX "cash_advances_disbursement_account_id_idx" ON "cash_advances"("disbursement_account_id");
ALTER TABLE "cash_advances" ADD CONSTRAINT "cash_advances_requestor_party_id_fkey"
  FOREIGN KEY ("requestor_party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "cash_advances" ADD CONSTRAINT "cash_advances_disbursement_type_id_fkey"
  FOREIGN KEY ("disbursement_type_id") REFERENCES "default_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "cash_advances" ADD CONSTRAINT "cash_advances_disbursement_account_id_fkey"
  FOREIGN KEY ("disbursement_account_id") REFERENCES "chart_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

COMMIT;
