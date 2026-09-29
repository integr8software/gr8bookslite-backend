ALTER TABLE `requests_for_payment`
  ADD COLUMN `term_id` BIGINT NULL,
  ADD COLUMN `term_name_snapshot` VARCHAR(255) NULL,
  ADD COLUMN `payment_type_id` BIGINT NULL,
  ADD COLUMN `payment_type_name_snapshot` VARCHAR(255) NULL;

UPDATE `requests_for_payment` AS rfp
LEFT JOIN `payment_types` AS payment_type
  ON payment_type.`company_id` = rfp.`company_id`
  AND LOWER(payment_type.`name`) = LOWER(rfp.`payment_method`)
SET rfp.`payment_type_id` = payment_type.`id`,
    rfp.`payment_type_name_snapshot` = rfp.`payment_method`;

ALTER TABLE `requests_for_payment` DROP COLUMN `payment_method`;
