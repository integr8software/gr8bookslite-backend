

-- CreateTable
CREATE TABLE "journal_voucher_details" (
    "id" BIGSERIAL NOT NULL,
    "jv_id" BIGINT NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER,
    "line_number" INTEGER NOT NULL,
    "date" DATE,
    "party_id" BIGINT,
    "party_code_snapshot" VARCHAR(80),
    "party_name_snapshot" VARCHAR(255),
    "responsibility_center_id" BIGINT,
    "responsibility_center_code_snapshot" VARCHAR(80),
    "responsibility_center_snapshot" VARCHAR(150),
    "client_row_id" VARCHAR(80),
    "source" VARCHAR(30) NOT NULL,
    "voucher_no" VARCHAR(80) NOT NULL DEFAULT '',
    "maintenance_type_source" VARCHAR(30),
    "maintenance_type_snapshot" VARCHAR(250),
    "default_account_id" BIGINT,
    "service_id" BIGINT,
    "account_id" BIGINT,
    "vat_type_snapshot" VARCHAR(100),
    "atc_snapshot" VARCHAR(100),
    "reference_no" VARCHAR(250),
    "debit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "credit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "account_code_snapshot" VARCHAR(80),
    "account_title_snapshot" VARCHAR(250),
    "gross_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "vat_type_id" INTEGER,
    "vat_percent" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "vat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "net_of_vat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "atc_id" INTEGER,
    "atc_treatment" VARCHAR(20) NOT NULL DEFAULT 'None',
    "atc_rate" DECIMAL(8,4) NOT NULL DEFAULT 0,
    "atc_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "net_payable_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "particulars" VARCHAR(500),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "journal_voucher_details_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "journal_voucher_details_vat_type_id_idx" ON "journal_voucher_details"("vat_type_id");

-- CreateIndex
CREATE INDEX "journal_voucher_details_atc_id_idx" ON "journal_voucher_details"("atc_id");

-- CreateIndex
CREATE INDEX "journal_voucher_details_company_idx" ON "journal_voucher_details"("company_id");

-- CreateIndex
CREATE INDEX "journal_voucher_details_party_id_idx" ON "journal_voucher_details"("party_id");

-- CreateIndex
CREATE INDEX "journal_voucher_details_default_account_id_idx" ON "journal_voucher_details"("default_account_id");

-- CreateIndex
CREATE INDEX "journal_voucher_details_service_id_idx" ON "journal_voucher_details"("service_id");

-- CreateIndex
CREATE INDEX "journal_voucher_details_account_id_idx" ON "journal_voucher_details"("account_id");

-- CreateIndex
CREATE INDEX "journal_voucher_details_responsibility_center_id_idx" ON "journal_voucher_details"("responsibility_center_id");

-- CreateIndex
CREATE INDEX "journal_voucher_details_company_id_branch_unit_id_date_idx" ON "journal_voucher_details"("company_id", "branch_unit_id", "date");

-- CreateIndex
CREATE INDEX "journal_voucher_details_company_id_source_voucher_no_idx" ON "journal_voucher_details"("company_id", "source", "voucher_no");

-- CreateIndex
CREATE UNIQUE INDEX "journal_voucher_details_voucher_line_key" ON "journal_voucher_details"("jv_id", "line_number");

-- AddForeignKey
ALTER TABLE "journal_voucher_details" ADD CONSTRAINT "journal_voucher_details_jv_id_fkey" FOREIGN KEY ("jv_id") REFERENCES "journal_vouchers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_voucher_details" ADD CONSTRAINT "journal_voucher_details_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_voucher_details" ADD CONSTRAINT "journal_voucher_details_responsibility_center_id_fkey" FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_voucher_details" ADD CONSTRAINT "journal_voucher_details_default_account_id_fkey" FOREIGN KEY ("default_account_id") REFERENCES "default_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_voucher_details" ADD CONSTRAINT "journal_voucher_details_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services_maintenance"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_voucher_details" ADD CONSTRAINT "journal_voucher_details_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "chart_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_voucher_details" ADD CONSTRAINT "journal_voucher_details_vat_type_id_fkey" FOREIGN KEY ("vat_type_id") REFERENCES "taxes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_voucher_details" ADD CONSTRAINT "journal_voucher_details_atc_id_fkey" FOREIGN KEY ("atc_id") REFERENCES "taxes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Preserve every legacy source row and its order. Ambiguous lookup matches remain nullable with snapshots intact.
INSERT INTO "journal_voucher_details" ("jv_id", "company_id", "branch_unit_id", "line_number", "client_row_id", "source", "voucher_no", "maintenance_type_source", "maintenance_type_snapshot", "account_code_snapshot", "account_title_snapshot", "party_code_snapshot", "party_name_snapshot", "responsibility_center_snapshot", "vat_type_snapshot", "atc_snapshot", "atc_treatment", "particulars", "reference_no", "updated_at", "created_at", "gross_amount", "vat_percent", "vat_amount", "net_of_vat_amount", "atc_rate", "atc_amount", "net_payable_amount", "debit", "credit", "account_id", "party_id", "responsibility_center_id", "default_account_id", "service_id", "vat_type_id", "atc_id", "date")
SELECT j.id,
       j.company_id,
       j.branch_unit_id,
       source_row.ordinality,
       source_row.value->>'id',
       COALESCE(source_row.value->>'source', 'JV'),
       COALESCE(source_row.value->>'voucherNo', ''),
       source_row.value->>'maintenanceTypeSource',
       source_row.value->>'maintenanceTypeName',
       source_row.value->>'accountCode',
       source_row.value->>'accountTitle',
       source_row.value->>'partyCode',
       source_row.value->>'partyName',
       source_row.value->>'responsibilityCenter',
       source_row.value->>'vatType',
       source_row.value->>'atc',
       COALESCE(NULLIF(source_row.value->>'atcTreatment', ''), 'None'),
       source_row.value->>'particulars',
       source_row.value->>'referenceNo',
       j.updated_at,
       j.created_at,
       CASE WHEN source_row.value->>'grossAmount' ~ '^-?[0-9]+([.][0-9]+)?$' THEN (source_row.value->>'grossAmount')::numeric ELSE 0 END,
       CASE WHEN source_row.value->>'vatPercent' ~ '^-?[0-9]+([.][0-9]+)?$' THEN (source_row.value->>'vatPercent')::numeric ELSE 0 END,
       CASE WHEN source_row.value->>'vatAmount' ~ '^-?[0-9]+([.][0-9]+)?$' THEN (source_row.value->>'vatAmount')::numeric ELSE 0 END,
       CASE WHEN source_row.value->>'netOfVat' ~ '^-?[0-9]+([.][0-9]+)?$' THEN (source_row.value->>'netOfVat')::numeric ELSE 0 END,
       CASE WHEN source_row.value->>'atcPercent' ~ '^-?[0-9]+([.][0-9]+)?$' THEN (source_row.value->>'atcPercent')::numeric ELSE 0 END,
       CASE WHEN source_row.value->>'atcAmount' ~ '^-?[0-9]+([.][0-9]+)?$' THEN (source_row.value->>'atcAmount')::numeric ELSE 0 END,
       CASE WHEN source_row.value->>'netPayableAmount' ~ '^-?[0-9]+([.][0-9]+)?$' THEN (source_row.value->>'netPayableAmount')::numeric ELSE 0 END,
       CASE WHEN source_row.value->>'debit' ~ '^-?[0-9]+([.][0-9]+)?$' THEN (source_row.value->>'debit')::numeric ELSE 0 END,
       CASE WHEN source_row.value->>'credit' ~ '^-?[0-9]+([.][0-9]+)?$' THEN (source_row.value->>'credit')::numeric ELSE 0 END,
       (SELECT min(id) FROM "chart_accounts" WHERE company_id=j.company_id AND account_code=source_row.value->>'accountCode' HAVING count(*) = 1),
       (SELECT min(id) FROM "parties" WHERE company_id=j.company_id AND (id::text=source_row.value->>'partyId' OR party_code_no=source_row.value->>'partyCode' OR party_name=source_row.value->>'partyName' OR trim(concat_ws(' ',first_name,middle_name,last_name,suffix_name))=source_row.value->>'partyName') HAVING count(*) = 1),
       (SELECT min(id) FROM "responsibility_centers" WHERE company_id=j.company_id AND (id::text=source_row.value->>'responsibilityCenterId' OR name=source_row.value->>'responsibilityCenter') HAVING count(*) = 1),
       (SELECT min(id) FROM "default_accounts" WHERE company_id=j.company_id AND id::text=source_row.value->>'maintenanceTypeId' AND ((source_row.value->>'maintenanceTypeSource'='COLLECTION' AND type='COLLECTION') OR (source_row.value->>'maintenanceTypeSource'='DISBURSEMENT' AND type IN ('EXPENSE','FIXED_ASSET'))) HAVING count(*) = 1),
       (SELECT min(id) FROM "services_maintenance" WHERE company_id=j.company_id AND id::text=source_row.value->>'maintenanceTypeId' AND source_row.value->>'maintenanceTypeSource'='SERVICE' HAVING count(*) = 1),
       (SELECT min(id) FROM "taxes" WHERE id::text=source_row.value->>'vatType' OR source_key=source_row.value->>'vatType' OR tax_code=source_row.value->>'vatType' HAVING count(*) = 1),
       (SELECT min(id) FROM "taxes" WHERE id::text=source_row.value->>'atc' OR source_key=source_row.value->>'atc' OR tax_code=source_row.value->>'atc' HAVING count(*) = 1),
       CASE WHEN source_row.value->>'date' ~ '^\d{4}-\d{2}-\d{2}$' THEN (source_row.value->>'date')::date ELSE NULL END
FROM "journal_vouchers" j CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(j.source_details)='array' THEN j.source_details ELSE '[]'::jsonb END) WITH ORDINALITY AS source_row(value, ordinality);

-- Fill lookup snapshots omitted by older clients without changing their recorded names.
UPDATE "journal_voucher_details" d SET responsibility_center_code_snapshot=c.code FROM responsibility_centers c WHERE d.responsibility_center_id=c.id;
UPDATE "journal_voucher_details" d SET party_code_snapshot=p.party_code_no FROM parties p WHERE d.party_id=p.id AND d.party_code_snapshot IS NULL;
