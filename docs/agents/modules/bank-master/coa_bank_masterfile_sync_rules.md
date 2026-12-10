# Chart of Accounts and Bank Accounts Link Rules

Decision 2026-12-09 (user). This replaces the earlier two-way sync, in which each module created the other's record.

## Rules

- **Chart of Accounts creates plain accounts only.** This includes Specific accounts under Cash in Banks. COA has no Bank Details tab and no `linkedDetails` payload, and it never creates a Bank Accounts record.
- **Bank Accounts never creates a COA account.** On create and update the user selects an existing account (`coaId`). Import rows name the account by `accountCode`.
- **Any active posting account can be selected.** It does not have to be under Cash in Banks.
- **Several banks may share one COA account.** There is no uniqueness check.
- **Activating a bank** runs `ChartAccountBankSyncService.validateLinkedPairOrThrow`. The bank fields must be complete: bank, account name, number, type, currency, and an exchange rate for a foreign currency. The linked COA account must be in the same company, have a code and a title, be a posting account and be ACTIVE. When the COA account has a currency, it must match the bank's.
- **A bank's status never changes its COA account.** Activating, deactivating or editing a bank leaves the COA account alone.
- **Deactivating a COA account still deactivates its banks.** The cascade covers banks linked to the account and to every descendant it deactivates.
- **Activating a COA account needs no bank.**
- **COA moves are not restricted by bank links.** An account may be moved into or out of Cash in Banks.

## Known Risk

Disbursement Voucher check-number validation finds the bank by its COA account code. Cash Voucher check-number validation filters by the bank's COA id. When several banks share one COA account, their issued-check numbers are checked together, and the DV lookup uses the first matching bank. See `assertBankCheckNumbersAvailable` and `assertVoucherBankCheckNumbersAvailable` in `src/books/maintenance/bank-accounts/bank-accounts.service.ts`.
