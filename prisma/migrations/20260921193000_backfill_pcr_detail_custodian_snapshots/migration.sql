UPDATE "petty_cash_replenishment_details" AS detail
SET
  "custodian_code_snapshot" = voucher."party_code_snapshot",
  "custodian_name_snapshot" = voucher."party_name_snapshot"
FROM "petty_cash_vouchers" AS voucher
WHERE voucher."company_id" = detail."company_id"
  AND voucher."transaction_no" = detail."petty_cash_no"
  AND (
    detail."custodian_code_snapshot" IS NULL
    OR detail."custodian_name_snapshot" IS NULL
  );

UPDATE "petty_cash_replenishment_details" AS detail
SET
  "custodian_code_snapshot" = COALESCE(detail."custodian_code_snapshot", replenishment."party_code_snapshot"),
  "custodian_name_snapshot" = COALESCE(detail."custodian_name_snapshot", replenishment."party_name_snapshot")
FROM "petty_cash_replenishments" AS replenishment
WHERE replenishment."id" = detail."replenishment_id"
  AND (
    detail."custodian_code_snapshot" IS NULL
    OR detail."custodian_name_snapshot" IS NULL
  );
