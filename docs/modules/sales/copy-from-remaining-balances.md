# Copy From remaining balances

When an item is removed from a copied document, that line does not consume the source. A later copy presents the remaining source lines. Active SOs reserve SQ lines; posted DRs consume SO lines; approved or posted SIs consume DR lines. SQ→SO retains source quotation entry IDs; SO→DR retains source order entry IDs; DR→SI retains source receipt line IDs. Legacy SI lines without a receipt line ID are matched by receipt number, item code, and UOM only when that identifies one line.

A Sales Order can have multiple Delivery Receipts. The first DR may use the linked SO number; later DRs use an available DR sequence number. DR posting locks the linked SO and checks all posted DR quantities for each SO line. SI approval or posting locks referenced DRs and checks all approved or posted SI quantities for each DR line. Cancelled receipts and invoices do not consume a source balance.

CR Copy From uses the unpaid Sales Invoice amount. It subtracts gross collections in posted CR detail lines whose reference number matches that SI. Fully collected invoices are removed from the candidate list. CR posting locks the invoice and rejects a collection above its remaining amount. Other CR copy sources retain their existing behavior.

## DR Qty and Unserved DR Qty on Sales Invoice lines

Added 2026-11-23. Each SI line copied from a DR shows DR Qty (the source DR line quantity) and Unserved DR Qty (DR Qty minus the quantity on other approved, posted or closed SIs). The invoice being edited is not counted against itself. `SalesInvoiceService` create and update run `assertSalesInvoiceReceiptBalance` on every save that links a DR, including drafts, so no save can invoice more than the unserved quantity. Drafts skip zero-quantity lines (`allowZeroQuantity`); approval and posting keep the full check. Tests: `src/books/sales/sales-invoice/sales-invoice.service.spec.ts` ("rejects a draft that invoices more than the Unserved DR Qty").

## Partial invoicing and reversals

Added 2026-11-23. A DR can be billed by several SIs; the sum on approved, posted and closed SIs per DR line can never exceed the delivered quantity (`assertSalesInvoiceReceiptBalance`, DR rows locked `FOR UPDATE`). Cancelling an SI (its reversal) releases its quantity. Reactivating a cancelled SI (`updateStatus` from `Cancelled`) re-checks that every referenced DR is still posted and that the released quantity was not invoiced elsewhere in the meantime. A DR cannot be reversed while a non-cancelled SI references it, and a reversed (cancelled) DR can no longer be referenced. Tests: `sales-invoice-receipt-balance.spec.ts` (partial invoices), `sales-invoice.service.spec.ts` ("reactivating a cancelled invoice"), `delivery-receipt.service.spec.ts` (reversal block).

## CWT on collections from a Sales Invoice

Added 2026-11-23. A Sales Invoice debits CWT to the CWT receivable and its AR is already net of CWT, so the CR copy amount is that net AR. The copy source returns `invoiceCwtAmount`, the CR `findOne` returns `invoiceCwtReferences`, and `assertCollectionReceiptInvoiceBalance` rejects a CR line with a CWT code or amount that collects an SI with CWT: "CWT is already recorded on Sales Invoice <no>; remove the CWT code from this Collection Receipt line." Tests: `collection-receipt-invoice-balance.spec.ts`, `collection-receipt-copy-source.service.spec.ts`.

## FIFO source priority

Within the same branch and customer, Copy From offers the earliest approved or posted source with a remaining balance. SQ→SO uses SQ approval time, SO→DR uses SO approval time, DR→SI uses DR posting time, and SI→CR uses SI approval time. A newer source cannot be approved or posted downstream while an older source still has unprocessed quantity or an unpaid amount. Equal timestamps use the source ID as the tie breaker. The FIFO checks also run on the server when a downstream document is approved or posted, including direct workflow links. Earlier approvals from before this feature use their previous last status update as the ordering timestamp; new approvals store the exact time.
