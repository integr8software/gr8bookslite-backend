# SI and DR number order = date order = FIFO order

Business decision (2026-11-26): for Sales Invoices and Delivery Receipts, the official number order, the document date order, and the FIFO order must agree.

Problem it fixes: official SI numbers are issued at posting. Two drafts with the same date could post out of creation order (draft B posted first gets SI-0001, draft A later gets SI-0002). FIFO ordered by date then record id, so a Collection Receipt was told to "complete older SI-0002" while SI-0001 was open. A backdated SI caused the same problem.

## Rules

1. **No backdating when a number is issued.** When an SI or DR gets its official number, its date may not be earlier than the latest numbered document of the same company + branch series.
   - SI: `SI date cannot be earlier than the last posted Sales Invoice <no> (<date>).`
   - DR: `DR date cannot be earlier than the last posted Delivery Receipt <no> (<date>).`
   - Cancelled documents count (their number stays used). Temporary (`TMP-`) numbers do not count. SI MANUAL-mode drafts with a typed number count only after they are issued (status not `Draft` / `Active`). A DR counts when its number is no longer its `temporaryId`.
2. **Edit after approval keeps the number.** No check runs when a re-approved document keeps its number and date. When the date of a numbered document changes, the new date must stay between the dates of its previous and next numbers:
   - `SI date must be on or after <prevNo> (<date>).` / `SI date must be on or before <nextNo> (<date>).` DR uses the same messages with "DR".
3. **FIFO order for SI and DR:** document date (calendar day), then official number in natural order (SI-0010 after SI-0009), then record id. SQ and SO FIFO stay on date, then id.

Number issuing is unchanged: one sequential series per branch, never reused, no suffixes. DR numbers still copy the linked SO running number when free.

## Where it runs

- Helper: `src/books/sales/sales-document-number-order.ts` (`compareTransactionNumbers`, `compareNumberedDocuments`, `assertNotBackdated`, `assertDateWithinNumberNeighbors`).
- No backdating:
  - `SalesInvoiceService.create` (Posted), `update` and `updateStatus` (Posted), whenever `issueOfficialNumber` returns a number.
  - Approval Management approve path for `SALE` (temporary SI number) and `DR` (temporary DR number).
- Date edits: `SalesInvoiceService.update` and `DeliveryReceiptService.update`, only when the document has an issued number and the date changed.
- FIFO: `assertFirstInvoiceForCollection` and `assertFirstReceiptForInvoice` in `src/books/sales/sales-flow-fifo.ts`.
- CR Copy From SI list (`collection-receipt-copy-source.service.ts`) uses the same order (previously `approvedAt`).
- Frontend: `compareNumberedSalesFlowSources` in `gr8bookslite-frontend` `packages/src/products/books/data/sales/SalesFlowFifo.ts`, used for the SI Copy From DR list and the CR Copy From SI list.

Tests: `sales-document-number-order.spec.ts`, `sales-flow-fifo.spec.ts`, `sales-invoice.service.spec.ts`, `delivery-receipt.service.spec.ts`.
