# Purchase Journal (PJ)

Records a supplier purchase as a balanced set of GL entry lines.

## Implemented behavior

- API: `/v1/purchasing/purchase-journal` (`src/books/purchasing/purchase-journal/`).
  - `GET /` list (search: PJ no., supplier code/name, invoice no., reference), `GET /:id`.
  - `GET /transaction-number` suggests the next number from Transaction Number Setup (module `PJ`).
  - `POST /`, `PATCH /:id` save. `saveAsDraft: true` keeps `DRAFT`; otherwise status becomes `FOR_APPROVAL`.
  - `PATCH /:id/status`, `DELETE /:id/draft`.
- Tables: `purchase_journals`, `purchase_journal_details` (migration `20261118130000_purchase_journal`).
- Numbering: `resolveTransactionNumberForCompanyBranch` on create. Auto mode ignores the requested number; manual mode requires it.
- Header stores supplier/RC snapshots plus `total_debit` / `total_credit`.
- Lines must reference an active posting `chart_accounts` row by code. Party and RC on a line are optional and resolved by code/name.

## Rules (`purchase-journal-lines.util.ts`, covered by `purchase-journal-lines.util.spec.ts`)

- Blank rows are dropped. A kept row needs an account and cannot carry both debit and credit (drafts included).
- Submission needs at least two lines, a positive amount on every line, total > 0, and debit = credit (2-decimal rounding).
- Editable statuses: `DRAFT`, `FOR_APPROVAL`, `DISAPPROVED`.
- Status transitions: `DRAFT -> CANCELLED`; `FOR_APPROVAL -> POSTED | DISAPPROVED | CANCELLED`; `POSTED -> CANCELLED`; `DISAPPROVED -> CANCELLED`.

## Not implemented (needs a decision)

- No GL posting: `POSTED` does not write `journal_entry_header` / `journal_entry_detail`.
- No approval-rule routing (`approval_transactions`); any user with company access can approve/post.
- No module-permission checks (`ensureModuleAction`), matching Purchase Request and Purchase Order.
- No PO/RR link beyond the free-text `reference_no`.
