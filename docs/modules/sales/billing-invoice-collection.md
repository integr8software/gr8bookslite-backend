# Billing Invoice collection (2026-11-27)

A Billing Invoice (BI) is collected through Collection Receipt (CR) Copy From. The CR detail stores the BI transaction number in `referenceNo`; there is no foreign key.

## Accounting

- BI journal (`journalEntryHeader.referenceType = 'BI'`), default rows built by the frontend: Dr Accounts Receivable (gross), Dr Sales Discount, Cr Output Tax, Cr Service Fees.
- CR journal settles the receivable: Dr Cash in Bank (and Creditable Withholding Tax when withheld), Cr the line account, which should be the BI receivable account.

## Rules

- **Copy From source.** `CollectionReceiptCopySourceService` (`src/books/cash-receipts/collection-receipt/copy-from/collection-receipt-copy-source.service.ts`) lists only `POSTED` BIs. Each candidate amount is the unpaid balance: `grossAmount` minus posted CR details with the same `referenceNo`. Fully collected BIs are hidden. The candidate carries the BI `receivableAccount` code and title. Draft and For Approval BIs were listed before this change.
- **Posting guard.** `assertCollectionReceiptInvoiceBalance` (`src/books/cash-receipts/collection-receipt/utils/collection-receipt-invoice-balance.ts`) runs on CR post (manual and Approval Management). It locks referenced posted BIs (`FOR UPDATE` on `billing_invoices`) and rejects a CR whose total with other posted CRs exceeds the BI `grossAmount`: `Collection exceeds the unpaid balance of Billing Invoice <no>.`
- **Journal status.** `BillingInvoiceService.updateStatus` updates the BI journal header status with the invoice in one transaction (`Posted`, `For Approval`, `Disapproved`, `Cancelled`, else `Draft`). Approval Management already did this. BIs posted before this change keep a `Draft` journal header; no backfill was run.

## Out of scope

Official Receipt, Acknowledgement Receipt and Provisional Receipt have no BI Copy From and no shared BI balance. A BI number typed into their `referenceNo` only shows in the workflow tracker.

## Tests

- `collection-receipt-copy-source.service.spec.ts`: posted-only, unpaid balance, receivable account.
- `collection-receipt-invoice-balance.spec.ts`: BI balance allowed and excess rejected.
- `billing-invoice.service.spec.ts`: journal header status follows `updateStatus`.

## Workflow link

The Billing Invoice page tracker opens `collection-receipt/add?source=billing-invoice&sourceId=<id>`. The `billing-invoice` Copy From source filters by `sourceId` when given, so the receipt loads only that posted BI.

## Frontend API (2026-11-27)

Until 2026-11-27 the frontend BI page saved through the Billing (B) endpoints, so those records live in `billings`, not `billing_invoices`. The page now uses `/sales/billing-invoice` and the BI number setup. Old BI-page records were not migrated.

## Approval (2026-11-27)

- User decision: Save always submits. `CreateBillingInvoiceDto.submitForApproval` (Save = true, Save as Draft = false/omitted). On create or update with `submitForApproval`, `BillingInvoiceService.applySubmission` sets the invoice to `FOR_APPROVAL` and its journal header (`referenceType 'BI'`) to `For Approval`, whether or not a BI approval rule matches.
- Approval Management lists BI through its journal header (`findPendingJournalHeaders`, status `For Approval`). Approve sets `POSTED` and the journal to `Posted`; disapprove sets `DISAPPROVED`; return sets `DRAFT`.
- Only `DRAFT` invoices can be edited, so a disapproved BI must be returned (or recreated) before it is changed.

## Temporary numbers (2026-11-27)

- Auto numbering: a new BI gets a temporary number (`<prefix>TMP-<n>`, for example `BITMP-000002`) from `generateTemporaryTransactionNumberForCompanyBranch`; `GET /sales/billing-invoice/transaction-number` returns that temporary preview. Manual numbering keeps the typed number.
- The official number from the BI setup is issued when the BI is posted: by Approval Management approval (`syncApprovedSourceTransaction`, `BI` handled like `SALE`: a `TMP-` number is temporary) or by `updateStatus` to POSTED. The BI journal header `referenceNo` is updated to the official number.
- BIs created before this change keep the official number they were given at creation.
