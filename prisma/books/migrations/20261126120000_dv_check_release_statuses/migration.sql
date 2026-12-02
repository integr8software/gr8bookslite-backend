-- Check statuses: UNRELEASED, RELEASED, CLEARED, CANCELLED (status stays VarChar).
ALTER TABLE "disbursement_voucher_check_releases"
  ADD COLUMN "cleared_at" DATE,
  ADD COLUMN "cleared_by_user_id" INTEGER,
  ADD COLUMN "cancelled_at" TIMESTAMP(3),
  ADD COLUMN "cancelled_by_user_id" INTEGER;
