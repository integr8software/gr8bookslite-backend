-- Date-only history has no known arrival time; leave exact instants null.
ALTER TABLE "cash_advances"
  ADD COLUMN "expected_event_at" TIMESTAMPTZ(3),
  ADD COLUMN "actual_event_at" TIMESTAMPTZ(3);
