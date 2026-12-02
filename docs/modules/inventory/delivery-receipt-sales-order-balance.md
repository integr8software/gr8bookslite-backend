# Delivery Receipt partial delivery and Sales Order balance

A Sales Order line can be delivered across several Delivery Receipts (partial delivery). The total DR qty for a Sales Order line may not exceed the Sales Order line qty.

Example: SO line qty 4. DR-1 delivers 2. DR-2 with qty 3 is rejected; DR-2 with qty 2 or less is accepted.

## Rule

- Remaining qty = SO line qty minus the qty on every other DR for the same Sales Order.
- Reserving DR statuses: `Draft`, `For Approval`, `Posted`. `Cancelled`, `Disapproved`, and deleted DRs do not reserve qty.
- The DR being edited is excluded, so its own previous qty never blocks it.
- DR lines match SO lines by `sourceSalesOrderEntryId`, else by the single SO line with the same item code and UOM (same rule as the FIFO checks in `src/books/sales/sales-flow-fifo.ts`). Unmatched DR lines are not checked.
- Comparison tolerance: 0.000001.
- Business decision (2026-11-20): Drafts reserve qty so two drafts cannot both claim the full SO qty. Delete or cancel a draft to free its qty.

## Where it runs

`assertSalesOrderDeliveryBalance` in `src/books/inventory/delivery-receipt/delivery-receipt-sales-order-balance.ts`, inside the Serializable transactions of `DeliveryReceiptService`:

- `create`
- `update` of a non-posted DR
- `updateStatus` to `Posted` (re-check before stock and FIFO checks)

Error (HTTP 400): `DR qty for {itemCode} ({qty}) exceeds the remaining Sales Order {soNo} qty ({remaining}).`

The frontend runs the same rule before saving (`validateDeliveryReceiptSalesOrderBalance`) and shows a negative, red Projected Remaining Qty for over-delivered lines.

Tests: `delivery-receipt-sales-order-balance.spec.ts`.

Reversing a posted DR frees its qty again: see `delivery-receipt-reversal.md`.
