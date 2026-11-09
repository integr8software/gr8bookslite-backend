ALTER TABLE "parties" ADD COLUMN "liquidation_term_id" BIGINT;
CREATE INDEX "parties_liquidation_term_id_idx" ON "parties"("liquidation_term_id");
ALTER TABLE "parties" ADD CONSTRAINT "parties_liquidation_term_id_fkey" FOREIGN KEY ("liquidation_term_id") REFERENCES "terms"("id") ON DELETE SET NULL ON UPDATE CASCADE;
