-- The preceding migration must backfill all legacy rows before removing the JSON column.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM journal_vouchers j
    WHERE (SELECT count(*) FROM journal_voucher_details d WHERE d.jv_id = j.id)
      < jsonb_array_length(CASE WHEN jsonb_typeof(j.source_details) = 'array' THEN j.source_details ELSE '[]'::jsonb END)
  ) THEN
    RAISE EXCEPTION 'Journal Voucher source detail backfill is incomplete; refusing to remove source_details';
  END IF;
END $$;

ALTER TABLE journal_vouchers DROP COLUMN source_details;
