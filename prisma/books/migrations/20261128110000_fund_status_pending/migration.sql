-- Fund status PENDING_FUNDING (from 20261127100000_fund_management) is renamed back to PENDING at user request
-- (2026-11-28). Renaming the enum value keeps every row and the column default; no backfill is needed.
ALTER TYPE "FundStatus" RENAME VALUE 'PENDING_FUNDING' TO 'PENDING';
