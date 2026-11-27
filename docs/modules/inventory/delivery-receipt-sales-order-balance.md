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

## Many Sales Orders on one DR (2026-11-26)

Business decision: one DR can deliver several Sales Orders of the same customer. Only the newest SO on the DR may stay partial.

Example: SO-1 (qty 4) and SO-2 (qty 5), SO-1 older. One DR may deliver 4 of SO-1 and 2 of SO-2. A DR with 3 of SO-1 and 5 of SO-2 is rejected because SO-1 is older and not complete.

- Header `soNo` lists every SO, oldest first: `SO-1, SO-2`. `salesOrderNoSnapshot` holds the same list (VARCHAR(500)).
- Header `salesOrderId` = the newest SO on the DR.
- Every SO on the DR is stored in the link table `delivery_receipt_sales_orders` (`DeliveryReceiptSalesOrder`). Migration `20261126120000_delivery_receipt_sales_orders` backfills it from `sales_order_id`.
- Each DR line carries `sourceSalesOrderId` (plus `sourceSalesOrderEntryId`). An untagged line belongs to the header SO, so legacy single-SO DRs work unchanged. With more than one SO, every positive line must be tagged.
- The balance is checked per SO: the qty of the same item on SO-1 and SO-2 never mixes.
- Every SO on the DR must be Approved, in the DR branch, and belong to one customer.
- Older SOs on the DR must be fully delivered by this DR plus other DRs. On save, other reserving DRs (`Draft`, `For Approval`, `Posted`) count. On posting, only `Posted` DRs count.
- FIFO (`assertFirstOrderForReceipt`): every approved SO of the customer that is older than the newest SO on the DR, and not on the DR, must already be fully delivered by posted DRs.
- DR approval amount = total gross amount of every SO on the DR.
- SO delivered qty and the SO line-edit lock read the link table and count only the DR lines tagged with that SO.

Error (HTTP 400): `Deliver the full remaining qty of older Sales Order {soNo} ({itemCode}). Only the newest Sales Order on this Delivery Receipt ({newestSoNo}) can be partial.`

Code: `assertOnlyNewestSalesOrderPartial`, `assertReceiptLinesTagged`, `receiptLinesForSalesOrder` in `delivery-receipt-sales-order-balance.ts`.
Frontend: Copy From lists every approved open SO (same customer only). Applying requires every older open SO of the customer to be selected too. The line grid shows an `SO No.` column. Frontend rule: `validateDeliveryReceiptNewestSalesOrderPartial`.
