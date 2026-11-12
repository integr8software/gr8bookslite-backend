ALTER TABLE "cash_advance_types" ADD COLUMN "liquidation_term_id" BIGINT;
CREATE INDEX "cash_advance_types_liquidation_term_id_idx" ON "cash_advance_types"("liquidation_term_id");
ALTER TABLE "cash_advance_types" ADD CONSTRAINT "cash_advance_types_liquidation_term_id_fkey" FOREIGN KEY ("liquidation_term_id") REFERENCES "terms"("id") ON DELETE SET NULL ON UPDATE CASCADE;
