-- Submission-time employee and Cash Advance Type limit evaluation shown to approvers.
-- Additive and nullable: existing records keep null and approvers fall back to a live evaluation.
ALTER TABLE "cash_advances"
  ADD COLUMN "limit_evaluation" JSONB;
