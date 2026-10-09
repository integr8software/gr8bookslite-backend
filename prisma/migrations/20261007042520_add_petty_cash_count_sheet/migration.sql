-- CreateTable
CREATE TABLE "petty_cash_count_sheets" (
    "id" BIGSERIAL NOT NULL,
    "company_id" INTEGER NOT NULL,
    "branch_unit_id" INTEGER,
    "sheet_no" VARCHAR(80) NOT NULL,
    "temporary_sheet_no" VARCHAR(120),
    "count_date" DATE NOT NULL,
    "count_time" VARCHAR(30) NOT NULL DEFAULT '12:00 PM',
    "petty_cash_fund_id" BIGINT,
    "petty_cash_fund_name" VARCHAR(150) NOT NULL DEFAULT '',
    "fund_code" VARCHAR(50) NOT NULL DEFAULT '',
    "custodian_name" VARCHAR(150) NOT NULL DEFAULT '',
    "counted_by" VARCHAR(150) NOT NULL DEFAULT '',
    "location" VARCHAR(150) NOT NULL DEFAULT '',
    "remarks" TEXT,
    "total_cash_on_hand" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_checks_on_hand" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_cash_and_checks" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_outstanding_pcvs" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "actual_petty_cash_on_hand" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "authorized_fund_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "over_short_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "status" VARCHAR(40) NOT NULL DEFAULT 'Draft',
    "prepared_by_name" VARCHAR(150),
    "prepared_by_title" VARCHAR(150),
    "prepared_at" TIMESTAMP(3),
    "witnessed_by_name" VARCHAR(150),
    "witnessed_by_title" VARCHAR(150),
    "witnessed_at" TIMESTAMP(3),
    "approved_by_name" VARCHAR(150),
    "approved_by_title" VARCHAR(150),
    "approved_at" TIMESTAMP(3),
    "created_by_user_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by_user_id" INTEGER,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "petty_cash_count_sheets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "petty_cash_count_denominations" (
    "id" BIGSERIAL NOT NULL,
    "count_sheet_id" BIGINT NOT NULL,
    "denomination" DECIMAL(12,2) NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 0,
    "amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "petty_cash_count_denominations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "petty_cash_count_checks" (
    "id" BIGSERIAL NOT NULL,
    "count_sheet_id" BIGINT NOT NULL,
    "bank_payee" VARCHAR(150) NOT NULL,
    "check_no" VARCHAR(50) NOT NULL,
    "check_date" DATE,
    "amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "petty_cash_count_checks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "petty_cash_count_vouchers" (
    "id" BIGSERIAL NOT NULL,
    "count_sheet_id" BIGINT NOT NULL,
    "pcv_id" BIGINT,
    "pcv_no" VARCHAR(80) NOT NULL,
    "pcv_date" DATE,
    "payee_particulars" TEXT,
    "amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "petty_cash_count_vouchers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "petty_cash_count_sheets_company_status_idx" ON "petty_cash_count_sheets"("company_id", "status");

-- CreateIndex
CREATE INDEX "petty_cash_count_sheets_company_count_date_idx" ON "petty_cash_count_sheets"("company_id", "count_date");

-- CreateIndex
CREATE UNIQUE INDEX "petty_cash_count_sheets_company_sheet_no_key" ON "petty_cash_count_sheets"("company_id", "sheet_no");

-- CreateIndex
CREATE INDEX "petty_cash_count_denominations_count_sheet_id_idx" ON "petty_cash_count_denominations"("count_sheet_id");

-- CreateIndex
CREATE INDEX "petty_cash_count_checks_count_sheet_id_idx" ON "petty_cash_count_checks"("count_sheet_id");

-- CreateIndex
CREATE INDEX "petty_cash_count_vouchers_count_sheet_id_idx" ON "petty_cash_count_vouchers"("count_sheet_id");

-- AddForeignKey
ALTER TABLE "petty_cash_count_sheets" ADD CONSTRAINT "petty_cash_count_sheets_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_count_sheets" ADD CONSTRAINT "petty_cash_count_sheets_branch_unit_id_fkey" FOREIGN KEY ("branch_unit_id") REFERENCES "company_units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_count_denominations" ADD CONSTRAINT "petty_cash_count_denominations_count_sheet_id_fkey" FOREIGN KEY ("count_sheet_id") REFERENCES "petty_cash_count_sheets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_count_checks" ADD CONSTRAINT "petty_cash_count_checks_count_sheet_id_fkey" FOREIGN KEY ("count_sheet_id") REFERENCES "petty_cash_count_sheets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "petty_cash_count_vouchers" ADD CONSTRAINT "petty_cash_count_vouchers_count_sheet_id_fkey" FOREIGN KEY ("count_sheet_id") REFERENCES "petty_cash_count_sheets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
