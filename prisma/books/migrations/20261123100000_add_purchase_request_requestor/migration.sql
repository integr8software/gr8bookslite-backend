-- Purchase Request Requestor: the employee who raised the request.
ALTER TABLE "purchase_request"
  ADD COLUMN "requestor_party_id" BIGINT,
  ADD COLUMN "requestor_code_snapshot" VARCHAR(80),
  ADD COLUMN "requestor_name_snapshot" VARCHAR(255);

CREATE INDEX "purchase_request_requestor_party_id_idx" ON "purchase_request"("requestor_party_id");

ALTER TABLE "purchase_request" ADD CONSTRAINT "purchase_request_requestor_party_id_fkey"
  FOREIGN KEY ("requestor_party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;
