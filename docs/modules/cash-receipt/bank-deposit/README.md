# Bank Deposit

## Goal

Record cash and check receipt items deposited into a company bank account. The module is under development and intended for workflow review.

## Implemented workflow

1. Select an active company bank account and deposit date.
2. Select eligible detail lines from posted Official Receipts, Collection Receipts, Acknowledgement Receipts, and Provisional Receipts. Cash is eligible when the payment type is Cash or when the receipt has no linked payment type and the detail has no check number (the receipt form's default Cash representation). A check payment must have a check number.
3. Save a draft with a deposit slip/reference and remarks. Drafts reserve their selected receipt detail lines so they cannot be assigned to another active deposit. Cancelling a draft releases them.
4. Post the draft. Posting refreshes the source details and rechecks that they are posted, eligible, unreserved, and use one currency compatible with the selected bank account.

Amounts are whole receipt detail lines; partial deposits are not implemented. Posted deposits cannot currently be cancelled or edited.

## Persistence and access

Backend API routes are under `/api/v1/cash-receipt/bank-deposit`. Deposit headers and source snapshots live in `bank_deposits` and `bank_deposit_details`; the source receipt ID and detail ID are recorded as polymorphic identifiers because the four receipt types use separate tables. Company, branch, active bank account, and `BD` module permissions are validated by the service. A branch-scoped PostgreSQL advisory lock serializes source reservation checks during create, update, and post.

Saving and posting validate only the selected receipt detail IDs. The eligible-source list still reads all posted receipt lines for the selected branch and may need pagination as data grows.

## Not implemented / requires review

- No journal entry is created when a deposit is posted. The accounting transfer treatment needs approval because receipt posting may already debit cash, checks on hand, or a bank account.
- Bank Reconciliation does not yet read Bank Deposit records; its current implementation uses in-memory sample data.
- Receipt cancellation does not yet check whether a posted receipt line is included in a posted deposit.
- Deposit approval workflow, partial line deposits, receipt-side reverse links, and audit trail events are not implemented.
- Bank deposit slip attachment and statement import are not implemented.

These limits are intentional for the first reviewable workflow and must be resolved before treating the module as production-complete.
