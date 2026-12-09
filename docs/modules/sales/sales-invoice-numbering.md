# Sales Invoice numbering controls

Implemented 2026-11-23.

## Configured series

- The SI series is the `SI` row in `transaction_number_sequences` (Transaction Number Setup), per branch.
- **AUTO:** a new SI gets a temporary number (`SI-TMP-…`). The official number is issued from the series when the SI is approved (`approval-management.service.ts`) or posted directly (`SalesInvoiceService.issueOfficialNumber` on create, update or status `Posted`).
- **MANUAL:** the SI No typed on the form is required on create and used as `transaction_no`. A MANUAL draft may change its number until approval. Numbers never change after approval, including when an approved SI is edited and sent back to approval.

## Duplicates

- DB unique key `(company_id, branch_unit_id, transaction_no)`.
- `assertTransactionNumberAvailable` and the `isIssued` check in `resolveTransactionNumberForCompanyBranch` give "SI No <n> is already used in this branch." A P2002 unique error is mapped to the same message.

## Issuance and void audit

- `NUMBER_ISSUED`: "SI No <n> issued (was <tmp>)." Written when an official number is issued (SI service, and approval completion for `SALE`).
- `PATCH /api/v1/sales/sales-invoice/:id/void` with `{ reason }` (3–500 chars):
  - sets status `Cancelled` and stores `formValues.void = { reason, voidedAt, voidedByUserId, voidedByName }`;
  - writes a `VOID` audit.
  - A numbered SI cannot be cancelled through `PATCH :id/status`; the response is "Void the Sales Invoice with a reason instead." Temporary-numbered drafts can still be cancelled.
- Reactivating keeps the `void` record as history, adds `reactivatedAt`, and writes a `REACTIVATE` audit.
- Voided numbers are never reused.

## Number register

- `GET /api/v1/sales/sales-invoice/number-register?branchUnitId=` returns every non-temporary SI number in the branch: date, customer, Issued/Voided, issued time, voided by, reason.
- It also returns `gaps`: missing numbers between the lowest and highest issued number, parsed with the series prefix, suffix and padding.

## Tests

- `src/books/sales/sales-invoice/sales-invoice.service.spec.ts` (`numbering controls`).
