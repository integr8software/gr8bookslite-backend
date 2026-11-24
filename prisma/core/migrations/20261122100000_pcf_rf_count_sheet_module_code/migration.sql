-- Count Sheet is renamed to PCF/RF Count Sheet (module code CS -> PRCS).
-- Renamed in place so role permissions, numbering setups and sidebar links that reference the
-- module or permission by id are kept. The module seed then upserts code PRCS onto the same rows.
UPDATE "modules" SET "code" = 'PRCS', "name" = 'PCF/RF Count Sheet'
WHERE "code" = 'CS' AND NOT EXISTS (SELECT 1 FROM "modules" WHERE "code" = 'PRCS');

UPDATE "permissions" SET "code" = 'PRCS', "name" = replace("name", 'Count Sheet', 'PCF/RF Count Sheet')
WHERE "code" = 'CS' AND NOT EXISTS (SELECT 1 FROM "permissions" WHERE "code" = 'PRCS');

UPDATE "module_system_sidebar" SET "key" = 'cash-disbursement-pcf-rf-count-sheet', "label" = 'PCF/RF Count Sheet'
WHERE "key" = 'cash-disbursement-count-sheet'
  AND NOT EXISTS (
    SELECT 1 FROM "module_system_sidebar" existing
    WHERE existing."key" = 'cash-disbursement-pcf-rf-count-sheet' AND existing."system_id" = "module_system_sidebar"."system_id"
  );

UPDATE "user_table_preferences" SET "module_key" = replace("module_key", 'count-sheet', 'pcf-rf-count-sheet')
WHERE "module_key" LIKE '%count-sheet%' AND "module_key" NOT LIKE '%pcf-rf-count-sheet%';
