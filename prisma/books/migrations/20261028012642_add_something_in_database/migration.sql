-- AlterTable
DO $$
BEGIN
  IF to_regclass('module_settings') IS NOT NULL THEN
    ALTER TABLE "module_settings" ALTER COLUMN "updated_at" DROP DEFAULT;
  END IF;
END $$;
