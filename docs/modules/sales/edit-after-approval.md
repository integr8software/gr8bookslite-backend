# Editing approved sales documents

Decided 2026-11-25. Editing an approved or posted Sales Quotation, Sales Order, Delivery Receipt, Sales Invoice (goods) or Collection Receipt sends it back to approval. Service Quotation and Service Invoice are out of scope and keep their own rules (approved records cannot be edited; Service Invoice edits only drafts).

## Rule

| Document | Editable from | Status after edit |
|---|---|---|
| Sales Quotation | Approved | `resolveSalesQuotationSubmissionStatus` (FOR_APPROVAL or DRAFT) |
| Sales Order | Approved | `resolveSalesOrderSubmissionStatus` |
| Delivery Receipt | Posted | `resolveDeliveryReceiptSubmissionStatus` |
| Sales Invoice | Approved, Posted, Closed | `Pending` (shown as For Approval) |
| Collection Receipt | Posted | FOR_APPROVAL when a CR approval rule exists, otherwise POSTED again |

Linked downstream documents do not block the edit (changed 2026-11-25 so the workflow tracker keeps working as in Add). Linked documents are not changed. SO lines stay locked after a Delivery Receipt posts.

## Sales Order follows the edited Sales Quotation

Decided 2026-11-25. After an SQ save, `SalesQuotationService.syncLinkedSalesOrder` makes the one active linked SO (not deleted, Cancelled or Disapproved) follow the saved SQ lines at full quoted quantities. Existing SO lines are matched by `sourceQuotationEntryIds` (else the single same item) and updated in place, so they keep their ids and Delivery Receipts that use them stay linked. New SQ lines are added to the SO, and SO lines whose SQ line was removed are deleted. The SO also gets the SQ customer name, gross amount and new `sourceQuotationEntryIds`, and goes back to approval (`approvedAt` cleared, `resolveSalesOrderSubmissionStatus`). It keeps its SO number. Nothing happens when the SO lines already match the SQ lines. The sync also runs when an SQ save has no changes, so saving an unchanged SQ catches up an SO that is behind (for example, SQs edited before the sync existed). The edit is rejected when:

- an SQ line is removed, or its qty is reduced below the qty already on reserving Delivery Receipts (Draft, For Approval, Posted; `reservedDeliveryQuantitiesBySalesOrderLine`), or
- several active SOs split the SQ (update those SOs instead), or
- the SQ changes branch.

This replaces `assertQuotationOrderBalances` on SQ save. The frontend invalidates the Sales Order list cache after an SQ update.

- The record keeps its official number. No temporary number is issued, and approval reuses the number already on the record.
- `approvedAt` (SQ, SO, SI) or `postedAt` (DR) or `postedAt`/`postedByUserId` (CR) is cleared.
- Approval Management resets the approval progress automatically, because the previous progress row is in a terminal Approved state (`ensureApprovalProgress`).
- SI journal is rebuilt with status For Approval (unposted) and is posted again on approval. CR journal moves to For Approval, or stays Posted when no CR approval rule exists. In that case the invoice balance and FIFO checks run again.
- The old post-approval locks are removed because the record is reviewed again: posted DR item, quantity, warehouse and SO locks, and approved SI DR reference and quantity locks. The normal draft balance checks apply instead (`assertSalesOrderDeliveryBalance`, `assertSalesInvoiceReceiptBalance`).

## Frontend

Delivery Receipt and Collection Receipt list actions and the CR view header now enable Edit for Posted records. SQ, SO and SI already allowed Edit.

## Tests

- `src/books/sales/sales-quotation/sales-quotation.service.spec.ts`: "sends an edited approved quotation back to approval and keeps its number", "adds new quotation lines to the linked Sales Order, keeps delivered lines, and sends it back to approval", "syncs a linked Sales Order that is behind even when the quotation itself has no changes", "leaves the linked Sales Order alone when its lines already match the quotation", "rejects removing a quotation line that is already on a Delivery Receipt", "rejects reducing a quotation line below its delivered qty".
- `src/books/sales/sales-order/sales-order.service.spec.ts`: "sends an edited approved order back to approval and keeps its number", "still sends an approved order with a linked Delivery Receipt back to approval".
- No automated test yet for the Delivery Receipt, Sales Invoice and Collection Receipt edit paths.

## FIFO order

Decided 2026-11-26. Sales flow FIFO (`src/books/sales/sales-flow-fifo.ts`, frontend `packages/src/products/books/data/sales/SalesFlowFifo.ts` in `gr8bookslite-frontend`) decides "older" by document date (calendar day: SQ `quotationDate`, SO `orderDate`, DR `documentDate`, SI `invoiceDate`), then by record id. Approval and posting times are not used, so editing and re-approving a document keeps its FIFO place. A back-dated document is older than documents created before it. Tests: `src/books/sales/sales-flow-fifo.spec.ts` ("keeps an edited and re-posted DR older than a DR with a later document date", "treats the lower id as older when the document dates match").
