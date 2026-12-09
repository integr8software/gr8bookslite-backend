-- Cash Advance liquidation reminders and overdue alerts (decision 2026-12-07): the daily job stamps these
-- so each Cash Advance gets one reminder and one overdue alert per due date.
ALTER TABLE "cash_advances"
  ADD COLUMN "liquidation_reminder_sent_at" TIMESTAMPTZ(3),
  ADD COLUMN "overdue_alert_sent_at" TIMESTAMPTZ(3);
