-- Journal Voucher header Project Name (same snapshot pattern as Cash / Disbursement Voucher).
ALTER TABLE "journal_vouchers"
  ADD COLUMN "project_id" BIGINT,
  ADD COLUMN "project_code_snapshot" VARCHAR(80),
  ADD COLUMN "project_name_snapshot" VARCHAR(255);

ALTER TABLE "journal_vouchers" ADD CONSTRAINT "journal_vouchers_project_id_fkey"
  FOREIGN KEY ("project_id") REFERENCES "project_maintenance"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "journal_vouchers_project_id_idx" ON "journal_vouchers"("project_id");
