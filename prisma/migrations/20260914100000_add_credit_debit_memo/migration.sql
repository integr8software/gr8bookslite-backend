-- CreateEnum
CREATE TYPE "CreditMemoStatus" AS ENUM ('DRAFT', 'FOR_APPROVAL', 'POSTED', 'DISAPPROVED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "DebitMemoStatus" AS ENUM ('DRAFT', 'FOR_APPROVAL', 'POSTED', 'DISAPPROVED', 'CANCELLED');

-- CreateTable
CREATE TABLE credit_memos (
    id BIGSERIAL NOT NULL,
    company_id INTEGER NOT NULL,
    branch_unit_id INTEGER NOT NULL,
    party_id BIGINT,
    responsibility_center_id BIGINT,
    transaction_no VARCHAR(80) NOT NULL,
    document_date DATE NOT NULL,
    party_code_snapshot VARCHAR(80) NOT NULL,
    party_name_snapshot VARCHAR(255) NOT NULL,
    rc_code_snapshot VARCHAR(50),
    rc_name_snapshot VARCHAR(150),
    project_code VARCHAR(80),
    project_name VARCHAR(255),
    credit_memo_type VARCHAR(150) NOT NULL,
    currency_code VARCHAR(10) NOT NULL,
    exchange_rate DECIMAL(18,6) NOT NULL,
    total_amount DECIMAL(18,2) NOT NULL DEFAULT 0,
    remarks VARCHAR(500),
    status "CreditMemoStatus" NOT NULL DEFAULT 'DRAFT',
    created_by_user_id INTEGER,
    updated_by_user_id INTEGER,
    submitted_by_user_id INTEGER,
    submitted_at TIMESTAMP(3),
    posted_by_user_id INTEGER,
    posted_at TIMESTAMP(3),
    disapproved_by_user_id INTEGER,
    disapproved_at TIMESTAMP(3),
    cancelled_by_user_id INTEGER,
    cancelled_at TIMESTAMP(3),
    created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP(3) NOT NULL,

    CONSTRAINT credit_memos_pkey PRIMARY KEY (id)
);

-- CreateTable
CREATE TABLE credit_memo_details (
    id BIGSERIAL NOT NULL,
    credit_memo_id BIGINT NOT NULL,
    company_id INTEGER NOT NULL,
    branch_unit_id INTEGER NOT NULL,
    line_number INTEGER NOT NULL,
    account_id BIGINT,
    account_code_snapshot VARCHAR(20) NOT NULL,
    account_title_snapshot VARCHAR(250) NOT NULL,
    particulars VARCHAR(500),
    debit DECIMAL(18,2) NOT NULL DEFAULT 0,
    credit DECIMAL(18,2) NOT NULL DEFAULT 0,
    vat_type VARCHAR(80),
    atc_code VARCHAR(80),
    party_code_snapshot VARCHAR(80),
    party_name_snapshot VARCHAR(255),
    responsibility_center_id BIGINT,
    responsibility_center_snapshot VARCHAR(150),
    ref_no VARCHAR(120),
    created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP(3) NOT NULL,

    CONSTRAINT credit_memo_details_pkey PRIMARY KEY (id)
);

-- CreateTable
CREATE TABLE debit_memos (
    id BIGSERIAL NOT NULL,
    company_id INTEGER NOT NULL,
    branch_unit_id INTEGER NOT NULL,
    party_id BIGINT,
    responsibility_center_id BIGINT,
    transaction_no VARCHAR(80) NOT NULL,
    document_date DATE NOT NULL,
    party_code_snapshot VARCHAR(80) NOT NULL,
    party_name_snapshot VARCHAR(255) NOT NULL,
    rc_code_snapshot VARCHAR(50),
    rc_name_snapshot VARCHAR(150),
    project_code VARCHAR(80),
    project_name VARCHAR(255),
    debit_memo_type VARCHAR(150) NOT NULL,
    currency_code VARCHAR(10) NOT NULL,
    exchange_rate DECIMAL(18,6) NOT NULL,
    total_amount DECIMAL(18,2) NOT NULL DEFAULT 0,
    remarks VARCHAR(500),
    status "DebitMemoStatus" NOT NULL DEFAULT 'DRAFT',
    created_by_user_id INTEGER,
    updated_by_user_id INTEGER,
    submitted_by_user_id INTEGER,
    submitted_at TIMESTAMP(3),
    posted_by_user_id INTEGER,
    posted_at TIMESTAMP(3),
    disapproved_by_user_id INTEGER,
    disapproved_at TIMESTAMP(3),
    cancelled_by_user_id INTEGER,
    cancelled_at TIMESTAMP(3),
    created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP(3) NOT NULL,

    CONSTRAINT debit_memos_pkey PRIMARY KEY (id)
);

-- CreateTable
CREATE TABLE debit_memo_details (
    id BIGSERIAL NOT NULL,
    debit_memo_id BIGINT NOT NULL,
    company_id INTEGER NOT NULL,
    branch_unit_id INTEGER NOT NULL,
    line_number INTEGER NOT NULL,
    account_id BIGINT,
    account_code_snapshot VARCHAR(20) NOT NULL,
    account_title_snapshot VARCHAR(250) NOT NULL,
    particulars VARCHAR(500),
    debit DECIMAL(18,2) NOT NULL DEFAULT 0,
    credit DECIMAL(18,2) NOT NULL DEFAULT 0,
    vat_type VARCHAR(80),
    atc_code VARCHAR(80),
    party_code_snapshot VARCHAR(80),
    party_name_snapshot VARCHAR(255),
    responsibility_center_id BIGINT,
    responsibility_center_snapshot VARCHAR(150),
    ref_no VARCHAR(120),
    created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP(3) NOT NULL,

    CONSTRAINT debit_memo_details_pkey PRIMARY KEY (id)
);

-- CreateIndex
CREATE UNIQUE INDEX credit_memos_company_branch_transaction_no_key ON credit_memos(company_id, branch_unit_id, transaction_no);
CREATE INDEX credit_memos_company_branch_status_idx ON credit_memos(company_id, branch_unit_id, status);
CREATE INDEX credit_memos_company_document_date_idx ON credit_memos(company_id, document_date);
CREATE INDEX credit_memos_party_id_idx ON credit_memos(party_id);
CREATE INDEX credit_memos_rc_id_idx ON credit_memos(responsibility_center_id);

-- CreateIndex
CREATE UNIQUE INDEX credit_memo_details_memo_line_key ON credit_memo_details(credit_memo_id, line_number);
CREATE INDEX credit_memo_details_company_branch_idx ON credit_memo_details(company_id, branch_unit_id);
CREATE INDEX credit_memo_details_account_id_idx ON credit_memo_details(account_id);
CREATE INDEX credit_memo_details_rc_id_idx ON credit_memo_details(responsibility_center_id);

-- CreateIndex
CREATE UNIQUE INDEX debit_memos_company_branch_transaction_no_key ON debit_memos(company_id, branch_unit_id, transaction_no);
CREATE INDEX debit_memos_company_branch_status_idx ON debit_memos(company_id, branch_unit_id, status);
CREATE INDEX debit_memos_company_document_date_idx ON debit_memos(company_id, document_date);
CREATE INDEX debit_memos_party_id_idx ON debit_memos(party_id);
CREATE INDEX debit_memos_rc_id_idx ON debit_memos(responsibility_center_id);

-- CreateIndex
CREATE UNIQUE INDEX debit_memo_details_memo_line_key ON debit_memo_details(debit_memo_id, line_number);
CREATE INDEX debit_memo_details_company_branch_idx ON debit_memo_details(company_id, branch_unit_id);
CREATE INDEX debit_memo_details_account_id_idx ON debit_memo_details(account_id);
CREATE INDEX debit_memo_details_rc_id_idx ON debit_memo_details(responsibility_center_id);

-- AddForeignKey
ALTER TABLE credit_memos ADD CONSTRAINT credit_memos_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE credit_memos ADD CONSTRAINT credit_memos_branch_unit_id_fkey FOREIGN KEY (branch_unit_id) REFERENCES company_units(id) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE credit_memos ADD CONSTRAINT credit_memos_party_id_fkey FOREIGN KEY (party_id) REFERENCES parties(id) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE credit_memos ADD CONSTRAINT credit_memos_responsibility_center_id_fkey FOREIGN KEY (responsibility_center_id) REFERENCES responsibility_centers(id) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE credit_memo_details ADD CONSTRAINT credit_memo_details_credit_memo_id_fkey FOREIGN KEY (credit_memo_id) REFERENCES credit_memos(id) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE credit_memo_details ADD CONSTRAINT credit_memo_details_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE credit_memo_details ADD CONSTRAINT credit_memo_details_branch_unit_id_fkey FOREIGN KEY (branch_unit_id) REFERENCES company_units(id) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE credit_memo_details ADD CONSTRAINT credit_memo_details_account_id_fkey FOREIGN KEY (account_id) REFERENCES chart_accounts(id) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE credit_memo_details ADD CONSTRAINT credit_memo_details_responsibility_center_id_fkey FOREIGN KEY (responsibility_center_id) REFERENCES responsibility_centers(id) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE debit_memos ADD CONSTRAINT debit_memos_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE debit_memos ADD CONSTRAINT debit_memos_branch_unit_id_fkey FOREIGN KEY (branch_unit_id) REFERENCES company_units(id) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE debit_memos ADD CONSTRAINT debit_memos_party_id_fkey FOREIGN KEY (party_id) REFERENCES parties(id) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE debit_memos ADD CONSTRAINT debit_memos_responsibility_center_id_fkey FOREIGN KEY (responsibility_center_id) REFERENCES responsibility_centers(id) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE debit_memo_details ADD CONSTRAINT debit_memo_details_debit_memo_id_fkey FOREIGN KEY (debit_memo_id) REFERENCES debit_memos(id) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE debit_memo_details ADD CONSTRAINT debit_memo_details_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE debit_memo_details ADD CONSTRAINT debit_memo_details_branch_unit_id_fkey FOREIGN KEY (branch_unit_id) REFERENCES company_units(id) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE debit_memo_details ADD CONSTRAINT debit_memo_details_account_id_fkey FOREIGN KEY (account_id) REFERENCES chart_accounts(id) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE debit_memo_details ADD CONSTRAINT debit_memo_details_responsibility_center_id_fkey FOREIGN KEY (responsibility_center_id) REFERENCES responsibility_centers(id) ON DELETE SET NULL ON UPDATE CASCADE;