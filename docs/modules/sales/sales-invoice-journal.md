# Sales Invoice journal entries

Implemented 2026-11-23.

## Generation

- The frontend builds the entries (`createSalesInvoiceAccountingEntries`):
  - Dr AR: net expected collection, on the customer's Default Receivable Account, else "Accounts Receivable - Trade".
  - Dr Sales Discount (ex-VAT).
  - Dr CWT receivable (1010104008).
  - Cr Output VAT.
  - Cr Sales, per item category account.
- They are saved in `formValues.accountEntries`.

## Posting checks

- `assertSalesInvoiceEntriesBalanced` (`src/books/sales/sales-invoice/sales-invoice-journal.ts`) runs:
  - on create and update for any status except Draft, Cancelled and Disapproved;
  - on `PATCH :id/status` → `Posted`;
  - on approval completion (`approval-management.service.ts`, `SALE`).
- It rejects:
  - "Add the accounting entries before posting the Sales Invoice." (amounts but no entries);
  - "Select an account code for every accounting entry with an amount.";
  - "Accounting entries are not balanced: debit X, credit Y."
- Drafts may be saved unbalanced.

## Journal rows

- `syncSalesInvoiceJournal` replaces `journal_entry_header` / `journal_entry_detail` for `reference_type = 'SI'` on every create and update.
  - Accounts are resolved by code in the company chart. An unknown code is rejected unless the invoice is a draft.
  - `jeno` comes from an advisory lock (namespace 7085) plus the company max.
- Header status:
  - Draft → `Draft`
  - For Approval/Pending → `For Approval`
  - Approved/Posted/Closed → `Posted`
  - Cancelled → `Cancelled`
- `setSalesInvoiceJournalStatus` follows status changes (approval, void, reactivate) and the newly issued SI No.

## Tests

- `sales-invoice-journal.spec.ts`.
- `sales-invoice.service.spec.ts` ("blocks posting unbalanced accounting entries but allows a draft").

## Known risk (pre-existing)

- Modules use different advisory lock namespaces for `jeno` (APV 7081, CV/DV 7082, CM 7083, DM 7084, receipts 9081, SI 7085).
- Two modules posting at the same moment can pick the same `jeno` and fail on the `(company_id, jeno)` unique key.
