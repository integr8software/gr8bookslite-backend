-- Fund lifecycle (decision 2026-11-28).
-- 1. PCV, PCR, RF, RFR and PCF/RF Count Sheet reach this status only on final approval (or on submit without an
--    approval rule), so SAVED is renamed APPROVED, matching Request for Payment. These documents post no journal
--    entries, so POSTED is not used. Renaming the enum value keeps every existing row; no backfill is needed.
ALTER TYPE "PettyCashVoucherStatus" RENAME VALUE 'SAVED' TO 'APPROVED';
ALTER TYPE "PettyCashReplenishmentStatus" RENAME VALUE 'SAVED' TO 'APPROVED';
ALTER TYPE "RevolvingFundStatus" RENAME VALUE 'SAVED' TO 'APPROVED';
ALTER TYPE "RevolvingFundReplenishmentStatus" RENAME VALUE 'SAVED' TO 'APPROVED';
ALTER TYPE "PcfRfCountSheetStatus" RENAME VALUE 'SAVED' TO 'APPROVED';
