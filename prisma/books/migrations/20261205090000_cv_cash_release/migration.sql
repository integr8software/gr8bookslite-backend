-- Cash Voucher Cash Release (decision 2026-12-02): a posted CV moves Cash Advance, fund and Request for Payment
-- steps forward only after its cash is released.
ALTER TABLE "cash_vouchers"
  ADD COLUMN "released_at" TIMESTAMP(3),
  ADD COLUMN "released_to" VARCHAR(255),
  ADD COLUMN "released_by_user_id" INTEGER,
  ADD COLUMN "release_remarks" VARCHAR(500),
  ADD COLUMN "release_correction_reason" VARCHAR(500);

-- Existing posted/closed CVs were treated as released when posted; keep them released so nothing moves back to pending.
UPDATE "cash_vouchers"
SET "released_at" = COALESCE("posted_at", "updated_at"),
    "released_to" = "party_name_snapshot",
    "released_by_user_id" = "posted_by_user_id"
WHERE "status" IN ('POSTED', 'CLOSED') AND "deleted_at" IS NULL;
