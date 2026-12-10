# Sales Invoice to Official, Acknowledgement and Provisional Receipts

Decided 2026-12-07. The sales flow ends with a choice of receipt: SQ > SO > DR > SI > CR, OR, AR or PR (PR uses module code `PVR`). An Official Receipt, Acknowledgement Receipt or Provisional Receipt collects a Sales Invoice the same way a Collection Receipt does. These receipts do not copy from a Sales Quotation directly.

## Link

A receipt detail line whose `referenceNo` equals a Sales Invoice `transactionNo` in the same company and branch collects that invoice. There is no new foreign key. Other references pass through unchanged, for example a Cash Advance, a Service Invoice or free text.

## Shared balance

All receipts of an invoice share one unpaid balance: the invoice's receivable entry (`receivableAmount`), or its gross amount when it has no receivable entry.

- A Collection Receipt counts when it is Posted. This is unchanged.
- An OR, AR or PR counts when it is Draft, For Approval or Posted, so an open receipt holds its amount. Disapproved, Cancelled and deleted receipts do not count. The code is `findSalesInvoiceOtherReceiptCollections` in `src/books/cash-receipts/utils/sales-invoice-other-receipts.ts`.
- The CR guard `assertCollectionReceiptInvoiceBalance` and the CR Copy From Sales Invoice candidates also subtract OR, AR and PR amounts.

`GET /v1/sales/sales-invoice/:id/receipt-balance` returns `totalAmount`, `collectedAmount` and `remainingAmount`. It also returns the party, currency, exchange rate and receivable account that the frontend uses to prefill the receipt.

## Guard

OR, AR and PR create and update call `assertSalesInvoiceReceiptCollection` (`src/books/cash-receipts/utils/sales-invoice-receipt-guard.ts`) inside the save transaction, after the details are written. For each referenced invoice, the guard does four things:

- It rejects the save unless the invoice is Approved or Posted (`CollectibleSalesInvoiceStatuses`, the same statuses a CR accepts).
- It rejects a line that withholds CWT when the invoice already deducted CWT. This is the same rule as the CR.
- It locks the invoice row with `SELECT ... FOR UPDATE`.
- It rejects the save when posted CRs, plus other open OR, AR and PR receipts, plus this receipt's lines, are more than the receivable.

## Out of scope

- OR, AR and PR approval posting does not re-run the guard. The amount is already reserved while the receipt is Draft or For Approval.
- Billing Invoice and Billing Statement are not covered.

Tests:
- `src/books/cash-receipts/utils/sales-invoice-receipt-guard.spec.ts`
- `src/books/cash-receipts/collection-receipt/utils/collection-receipt-invoice-balance.spec.ts`
- `src/books/cash-receipts/collection-receipt/copy-from/collection-receipt-copy-source.service.spec.ts`
