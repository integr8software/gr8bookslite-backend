-- Request for Payment Date Needed becomes a date and time.
-- Existing date-only values become 00:00 Asia/Manila on the same day, stored as UTC like the other timestamps.

-- AlterTable
ALTER TABLE "requests_for_payment"
  ALTER COLUMN "date_needed" SET DATA TYPE TIMESTAMP(3)
  USING (("date_needed"::timestamp AT TIME ZONE 'Asia/Manila') AT TIME ZONE 'UTC');
