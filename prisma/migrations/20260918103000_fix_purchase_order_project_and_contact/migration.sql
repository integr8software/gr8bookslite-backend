ALTER TABLE "purchase_order"
  DROP CONSTRAINT IF EXISTS "purchase_order_project_id_fkey";

ALTER TABLE "purchase_order"
  ADD COLUMN IF NOT EXISTS "contact_person_snapshot" VARCHAR(255);

ALTER TABLE "purchase_order"
  ADD CONSTRAINT "purchase_order_project_id_fkey"
  FOREIGN KEY ("project_id") REFERENCES "project_maintenance"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
