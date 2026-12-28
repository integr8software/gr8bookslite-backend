ALTER TABLE "requests_for_payment" ADD COLUMN "payment_schedules" JSONB;

ALTER TABLE "disbursement_voucher_details" ADD COLUMN "request_for_payment_schedule_id" VARCHAR(100);
