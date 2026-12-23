CREATE TYPE "BankReconciliationLineStatus" AS ENUM ('CLEARED', 'REVIEW', 'UNMATCHED', 'UNSUPPORTED');

CREATE TABLE "bank_reconciliations" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER NOT NULL,
    "bank_account_id" BIGINT NOT NULL,
    "ending_date" DATE NOT NULL,
    "statement_file_name" VARCHAR(255) NOT NULL,
    "statement_hash" VARCHAR(64) NOT NULL,
    "created_by_user_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "bank_reconciliations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "bank_reconciliation_lines" (
    "id" BIGSERIAL NOT NULL,
    "reconciliation_id" BIGINT NOT NULL,
    "row_no" INTEGER NOT NULL,
    "statement_date" DATE NOT NULL,
    "reference" VARCHAR(160) NOT NULL,
    "description" VARCHAR(500) NOT NULL,
    "debit" DECIMAL(18,2) NOT NULL,
    "credit" DECIMAL(18,2) NOT NULL,
    "status" "BankReconciliationLineStatus" NOT NULL,
    "bank_deposit_id" BIGINT,
    "cleared_by_user_id" INTEGER,
    "cleared_at" TIMESTAMP(3),
    CONSTRAINT "bank_reconciliation_lines_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "bank_reconciliation_events" (
    "id" BIGSERIAL NOT NULL,
    "reconciliation_id" BIGINT NOT NULL,
    "line_id" BIGINT,
    "action" VARCHAR(40) NOT NULL,
    "actor_user_id" INTEGER NOT NULL,
    "bank_deposit_id" BIGINT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "bank_reconciliation_events_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "bank_reconciliations_statement_key" ON "bank_reconciliations"("company_id", "branch_unit_id", "bank_account_id", "statement_hash");
CREATE INDEX "bank_reconciliations_company_id_branch_unit_id_bank_account_id_ending_date_idx" ON "bank_reconciliations"("company_id", "branch_unit_id", "bank_account_id", "ending_date");
CREATE UNIQUE INDEX "bank_reconciliation_lines_deposit_key" ON "bank_reconciliation_lines"("bank_deposit_id");
CREATE UNIQUE INDEX "bank_reconciliation_lines_reconciliation_id_row_no_key" ON "bank_reconciliation_lines"("reconciliation_id", "row_no");
CREATE INDEX "bank_reconciliation_lines_reconciliation_id_status_idx" ON "bank_reconciliation_lines"("reconciliation_id", "status");
CREATE INDEX "bank_reconciliation_events_reconciliation_id_created_at_idx" ON "bank_reconciliation_events"("reconciliation_id", "created_at");

ALTER TABLE "bank_reconciliations" ADD CONSTRAINT "bank_reconciliations_bank_account_id_fkey" FOREIGN KEY ("bank_account_id") REFERENCES "bank_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bank_reconciliation_lines" ADD CONSTRAINT "bank_reconciliation_lines_reconciliation_id_fkey" FOREIGN KEY ("reconciliation_id") REFERENCES "bank_reconciliations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bank_reconciliation_lines" ADD CONSTRAINT "bank_reconciliation_lines_bank_deposit_id_fkey" FOREIGN KEY ("bank_deposit_id") REFERENCES "bank_deposits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bank_reconciliation_events" ADD CONSTRAINT "bank_reconciliation_events_reconciliation_id_fkey" FOREIGN KEY ("reconciliation_id") REFERENCES "bank_reconciliations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bank_reconciliation_events" ADD CONSTRAINT "bank_reconciliation_events_line_id_fkey" FOREIGN KEY ("line_id") REFERENCES "bank_reconciliation_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
