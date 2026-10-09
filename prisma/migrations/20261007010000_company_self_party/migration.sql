ALTER TABLE "parties" ADD COLUMN "is_company_party" BOOLEAN NOT NULL DEFAULT false;

CREATE UNIQUE INDEX "parties_one_company_party_key"
  ON "parties" ("company_id") WHERE "is_company_party" = true;
