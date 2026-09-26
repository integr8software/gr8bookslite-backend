BEGIN;

CREATE TABLE "cash_advance_details" (
  "id" BIGSERIAL PRIMARY KEY,
  "cash_advance_id" BIGINT NOT NULL,
  "company_id" INTEGER NOT NULL,
  "branch_unit_id" INTEGER,
  "line_number" INTEGER NOT NULL,
  "party_id" BIGINT,
  "party_code_snapshot" VARCHAR(80) NOT NULL,
  "party_name_snapshot" VARCHAR(255) NOT NULL,
  "responsibility_center_id" BIGINT,
  "responsibility_center_code_snapshot" VARCHAR(80),
  "responsibility_center_snapshot" VARCHAR(150),
  "amount" DECIMAL(18,2) NOT NULL,
  "particulars" VARCHAR(500),
  "remarks" VARCHAR(500),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "cash_advance_details_cash_advance_id_fkey" FOREIGN KEY ("cash_advance_id") REFERENCES "cash_advances"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "cash_advance_details_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "cash_advance_details_branch_unit_id_fkey" FOREIGN KEY ("branch_unit_id") REFERENCES "company_units"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "cash_advance_details_responsibility_center_id_fkey" FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "cash_advance_details_advance_line_key" ON "cash_advance_details"("cash_advance_id", "line_number");
CREATE INDEX "cash_advance_details_company_idx" ON "cash_advance_details"("company_id");
CREATE INDEX "cash_advance_details_party_idx" ON "cash_advance_details"("party_id");
CREATE INDEX "cash_advance_details_rc_idx" ON "cash_advance_details"("responsibility_center_id");

CREATE TEMP TABLE cash_advance_split_map ON COMMIT DROP AS
WITH numbered AS (
  SELECT id, company_id, regexp_replace(transaction_no, '-L[0-9]+$', '', 'i') AS batch_no,
    FIRST_VALUE(id) OVER (
      PARTITION BY company_id, regexp_replace(transaction_no, '-L[0-9]+$', '', 'i')
      ORDER BY CASE WHEN transaction_no ~* '-L[0-9]+$' THEN 1 ELSE 0 END,
        COALESCE(substring(transaction_no FROM '-L([0-9]+)$')::int, 0), id
    ) AS header_id,
    ROW_NUMBER() OVER (
      PARTITION BY company_id, regexp_replace(transaction_no, '-L[0-9]+$', '', 'i')
      ORDER BY CASE WHEN transaction_no ~* '-L[0-9]+$' THEN 1 ELSE 0 END,
        COALESCE(substring(transaction_no FROM '-L([0-9]+)$')::int, 0), id
    ) AS line_number
  FROM cash_advances
)
SELECT * FROM numbered;

INSERT INTO cash_advance_details (
  id, cash_advance_id, company_id, branch_unit_id,
  line_number, party_id, party_code_snapshot, party_name_snapshot,
  responsibility_center_id, responsibility_center_code_snapshot, responsibility_center_snapshot,
  amount, particulars, remarks, created_at, updated_at
)
SELECT a.id, m.header_id, a.company_id, a.branch_unit_id,
  m.line_number, a.party_id, a.party_code_snapshot, a.party_name_snapshot,
  a.responsibility_center_id, a.responsibility_center_code_snapshot, a.responsibility_center_snapshot,
  a.amount, a.remarks, a.remarks, a.created_at, a.updated_at
FROM cash_advances a JOIN cash_advance_split_map m ON m.id = a.id;

SELECT setval(pg_get_serial_sequence('cash_advance_details', 'id'),
  GREATEST(COALESCE((SELECT MAX(id) FROM cash_advance_details), 0), 1),
  EXISTS(SELECT 1 FROM cash_advance_details));

DELETE FROM cash_advances a USING cash_advance_split_map m
WHERE a.id = m.id AND m.id <> m.header_id;

UPDATE cash_advances a SET transaction_no = m.batch_no, amount = totals.total_amount
FROM (SELECT DISTINCT header_id, batch_no FROM cash_advance_split_map) m
JOIN (SELECT cash_advance_id, SUM(amount) AS total_amount FROM cash_advance_details GROUP BY cash_advance_id) totals
  ON totals.cash_advance_id = m.header_id
WHERE a.id = m.header_id;

COMMIT;
