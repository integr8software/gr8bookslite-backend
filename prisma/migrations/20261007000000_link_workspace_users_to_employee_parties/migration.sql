ALTER TABLE "parties" ADD COLUMN "user_id" INTEGER;

CREATE UNIQUE INDEX "parties_company_user_key" ON "parties"("company_id", "user_id");

ALTER TABLE "parties" ADD CONSTRAINT "parties_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
