-- Keep existing module and permission IDs so assigned access and number sequences survive the code change.
UPDATE "modules"
SET "code" = 'CS'
WHERE "code" = 'PCCS'
  AND NOT EXISTS (SELECT 1 FROM "modules" WHERE "code" = 'CS');

UPDATE "permissions"
SET "code" = 'CS'
WHERE "code" = 'PCCS'
  AND NOT EXISTS (SELECT 1 FROM "permissions" WHERE "code" = 'CS');

UPDATE "customized_report_layouts" AS old_layout
SET "module_code" = 'CS'
WHERE old_layout."module_code" = 'PCCS'
  AND NOT EXISTS (
    SELECT 1 FROM "customized_report_layouts" AS new_layout
    WHERE new_layout."company_id" = old_layout."company_id"
      AND new_layout."branch_unit_id" = old_layout."branch_unit_id"
      AND new_layout."module_code" = 'CS'
  );

UPDATE "company_account_mappings" AS old_mapping
SET "module_code" = 'CS'
WHERE old_mapping."module_code" = 'PCCS'
  AND NOT EXISTS (
    SELECT 1 FROM "company_account_mappings" AS new_mapping
    WHERE new_mapping."company_id" = old_mapping."company_id"
      AND new_mapping."account_role" = old_mapping."account_role"
      AND new_mapping."module_code" = 'CS'
  );

UPDATE "ocr_module_configs" AS old_config
SET "module_code" = 'CS'
WHERE old_config."module_code" = 'PCCS'
  AND NOT EXISTS (
    SELECT 1 FROM "ocr_module_configs" AS new_config
    WHERE new_config."company_id" = old_config."company_id"
      AND new_config."module_code" = 'CS'
  );
