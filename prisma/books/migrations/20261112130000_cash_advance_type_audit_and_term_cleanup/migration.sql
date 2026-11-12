ALTER TABLE "cash_advance_types"
  DROP COLUMN "liquidation_required",
  DROP COLUMN "due_date_basis",
  DROP COLUMN "term",
  DROP COLUMN "term_unit",
  ADD COLUMN "created_by_user_id" INTEGER,
  ADD COLUMN "updated_by_user_id" INTEGER;
