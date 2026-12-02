# Stock deduction source

## Current release: no module deducts stock (Accounting-Only DR)

Business decision (2026-11-20, ticket "Accounting-Only DR UI Revision"): warehouse and inventory controls are excluded from the Delivery Receipt for the current release. This supersedes the earlier same-day decision that the posted DR is the only stock-out.

- Warehouse on hand = opening stock (`getWarehouseStockSnapshot` in `src/books/inventory/warehouse-stock/warehouse-stock-balance.ts`). `deliveredQuantity` is always 0 and `movements` is empty; the response shape is unchanged so the Warehouse Inventory Stock screen keeps working.
- Posting or approving a DR has no warehouse, opening-stock, or available-stock check. The DR form has no Warehouse field and no Warehouse, Stock Qty, Bin, Lot, Serial, or Expiry columns.
- DR posting (status change and approval) still runs the delivery quantity controls in `assertReceiptReadyForPosting` (`src/books/inventory/delivery-receipt/delivery-receipt-sales-order-balance.ts`): at least one positive line, approved Sales Order, every line matches one SO line, posted qty within SO qty, and the partial-delivery balance (`delivery-receipt-sales-order-balance.md`).
- Goods Issue is still a frontend browser-storage mock with no stock effect. Its form blocks DR or SO numbers as references so sales deliveries are never issued twice once stock tracking returns.
- Saved DRs keep any old `branch` / line `warehouse` values in their form values; they are ignored.

## When inventory returns

Choose one stock-out source for sales (DR or a Goods Issue backend), restore the stock check on posting, and make the other source reject sales deliveries.

Tests: `warehouse-stock-balance.spec.ts` (opening stock only, DRs not read), `delivery-receipt-sales-order-balance.spec.ts` (`assertReceiptReadyForPosting`).
