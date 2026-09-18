-- Purchase request projects are maintained in project_maintenance, not responsibility_centers.
ALTER TABLE "purchase_request"
  DROP CONSTRAINT IF EXISTS "purchase_request_project_id_fkey";

ALTER TABLE "purchase_request"
  ADD CONSTRAINT "purchase_request_project_id_fkey"
  FOREIGN KEY ("project_id") REFERENCES "project_maintenance"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
