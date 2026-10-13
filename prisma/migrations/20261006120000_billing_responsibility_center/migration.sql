ALTER TABLE "billings"
ADD COLUMN "responsibility_center_id" BIGINT,
ADD COLUMN "responsibility_center_snapshot" VARCHAR(150);

CREATE INDEX "billings_responsibility_center_id_idx"
ON "billings"("responsibility_center_id");

ALTER TABLE "billings"
ADD CONSTRAINT "billings_responsibility_center_id_fkey"
FOREIGN KEY ("responsibility_center_id") REFERENCES "responsibility_centers"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
