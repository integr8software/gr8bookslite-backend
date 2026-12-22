# Bank Accounts Backend Documentation

Bank Accounts (`BM`) records the company's bank accounts, the Chart of Accounts posting account each one uses, its check series, currency, and the company default bank. Receipts (CR, AR, OR, PVR) use it as the deposit bank. Vouchers (CV, DV) use it as the issuing bank, and Bank Deposit uses it as the destination. The controller, services, DTOs and utilities live in `src/books/financial-setup/bank-accounts/`. The shared check-number guard `assertBankCheckNumbersAvailable` is exported from `bank-accounts.service.ts`.

## Persistence and API

The Books Prisma schema at `prisma/books/models/maintenance.prisma` defines the following records.

| Record | Storage and constraints |
| --- | --- |
| `BankAccount` (`bank_accounts`) | One row per bank account per company. `coaId` is a required link to `ChartAccount` (`onDelete: Restrict`). Stores `bankName` (100), optional `branch` (100), `accountNumber` (100; empty string allowed), `accountName` (250, generated), optional `accountType`, `seriesStart` and `seriesEnd` (VarChar 50), `seriesDigits`, `currencyCode`, `currencyExchangeRate` (Decimal 18,6), `isDefault`, `status` (`ChartAccountStatus`: `ACTIVE`, `INACTIVE`), `createdByUserId`, `updatedByUserId` and timestamps. Indexed by COA, status, company plus status, and company plus bank, branch and number. **There is no unique key** on the bank identity; uniqueness is enforced in the service. |
| `BankAccountType` enum | `CHECKING`, `SAVINGS`, `CURRENT`, `TIME_DEPOSIT`, `CREDIT_CARD`. |

Several bank accounts may share one chart account (decision 2026-12-09). Banks are never seeded. Seeded `Cash in Bank - X` chart accounts stay in the Chart of Accounts until a user links a bank to them.

JWT-protected version 1 API under `/financial-setup/bank-accounts`. Paths are relative to `bank-accounts.controller.ts`.

| Endpoint | Contract and owner |
| --- | --- |
| `GET /` | Paginated list (`BankAccountsService.findAll`). Query `GetBankAccountListQueryDto`: `search` (bank, branch, account name, account number or linked account code), `status`, `currencyCode`, `page`, `limit` (max 500), `sortBy` (`bankName`, `branch`, `accountName`, `accountNumber`, `status`, `createdAt`, `updatedAt`; default `bankName`), `sortDirection`. Returns `{ bankAccounts, statistics: { totalBanks, activeBanks, inactiveBanks, defaultBanks }, pagination, permissions }`. Needs `BM:view`. |
| `GET /options` | Picker options (`BankAccountsLookupService.findOptionsForCompanyUser`). Active only unless `includeInactive=true`; optional `search` (bank, branch, account name) and `currencyCode`. Returns `{ banks: [{ id, bankName, accountName, maskedAccountNumber, currencyCode, status }] }`. Company access only. |
| `GET /:id` | One bank account with its linked chart account and `permissions`. Needs `BM:view`. 404 `Bank account not found.` |
| `POST /` | Create (`CreateBankAccountDto`). Needs `BM:create`. Returns `Bank account created successfully.` |
| `POST /import` | `{ banks: CreateBankAccountDto[] }`, 1–500 rows, all in one transaction. Needs `BM:create`. Returns `N bank account(s) imported successfully.` |
| `PATCH /:id` | Partial update (`UpdateBankAccountDto`). Needs `BM:update`. |
| `PATCH /:id/status` | `{ status }`. Needs `BM:update`. Returns `Bank account activated successfully.` or `Bank account inactivated successfully.` |

There is no delete endpoint.

## Lifecycle and status rules

1. **Create.** `validateBankInput` requires bank name, account type, series start, series end and positive integer series digits, with start not greater than end (numeric comparison). Import permits blank or `0` series start and end; blank bounds persist as null. The chart account comes from `coaId`, or from `accountCode` (10 digits) when `coaId` is absent (used by imports). A blank or `0` account code remains a row validation error until the user enters an existing posting account code. `BankAccountsSupportService.findLinkableChartAccountOrThrow` accepts only an active, non-deleted posting account of the company (`Select an active posting account.` or `No active posting account has account code …`). The bank is inserted as `INACTIVE` and activated only after the activation check passes, all in one transaction. The requested status defaults to `ACTIVE`.
2. **Activation check.** `ChartAccountBankSyncService.validateLinkedPairOrThrow` (`src/books/financial-setup/chart-of-accounts/services/chart-account-bank-sync.service.ts`) requires a complete bank record (bank name, account name, account number, account type, currency), an exchange rate above zero when the bank currency is not the company base currency, an active posting chart account of the same company, and a matching currency when the chart account has one. Failures read `Cannot activate bank account. …`.
3. **Update.** Merges the stored values with the request and validates the result. A new `coaId` or `accountCode` relinks the chart account. If the bank is active after the update, the activation check runs again.
4. **Status.** Activation runs the activation check; deactivation always succeeds. A bank status change never changes its chart account. Deactivating a chart account in COA deactivates every bank linked to it or its descendants; reactivating the chart account does not reactivate banks.
5. **Default bank.** Setting `isDefault = true` on create, import or update clears `isDefault` on every other bank of the company, so at most one default exists. An import may mark at most one row as default.

## Business rules

- **Account name.** `accountName` is always generated as `Cash in Bank - <bank> - <branch> - <account number>` (blank parts skipped). A client-sent `accountName` is ignored; it is regenerated whenever bank, branch, number or name is sent.
- **Duplicate bank.** Bank name, branch and account number together are unique per company, case-insensitive (`A bank account with the same bank, branch, and account number already exists.`). Imports also reject duplicates within the file (`Duplicate bank account in import: …`) and against existing banks (`Bank account already exists: …`).
- **Masking.** Option responses never return the raw account number. Numbers of four characters or fewer are fully masked; longer numbers show only the last four.
- **Check-number guard.** `assertBankCheckNumbersAvailable(tx, { companyId, bankId, checkNumbers, document, documentId })` is called by CR, AR, OR, PVR and DV saves. Cash Vouchers are not part of it, neither as callers nor as records it compares with: a Cash Voucher pays cash and has no check number. Its lines have no `check_no`, `check_date` or `check_status` columns (dropped by migration `20261222100000_drop_cash_voucher_detail_check_columns`). It rejects a check number repeated in the same transaction, and one already used for the same bank. Numeric check numbers compare without leading zeros. It locks the bank row (zero increment of `seriesDigits`) until the caller's transaction commits. Receipt checks (payer checks deposited to this bank) are compared only with receipts; issued checks (DV) are compared only with DV. DV identifies the bank by its chart account code, so banks that share one chart account are checked together. `assertVoucherBankCheckNumbersAvailable` resolves the DV bank from `paymentDetails.bankAccountCode`. A check number is taken from the first save (Draft and For Approval included). Only a Cancelled record frees it: the guard and `findUsedBankCheckNumbers` (the `used-check-numbers` endpoint) skip cancelled records, and uncancel checks the numbers again (user decision 2026-12-22). See `docs/agents/modules/bank-master/coa_bank_masterfile_sync_rules.md`.

## Permissions and access

- List and detail need `BM:view`; create and import need `BM:create`; update and status need `BM:update` (`ensureModuleAction`). Admin and Super Admin pass through the reserved-role bypass. List and detail responses include `permissions` from `getModulePermissions(user, companyId, 'BM', { includeImport: true })`.
- `GET /options` checks only active-company access, because transaction forms need the bank picker.
- Banks are company-wide; there is no branch scope.

## Frontend notes

Files are in `gr8bookslite-frontend/packages/src/products/books/{ui,hooks,services,validations,data}/financial-setup/bank-accounts/`.

- `BankAccountsValidation.ts` requires the account title (`coaId`), bank, currency, series start, end and digits in the regular form. The import preview permits blank or `0` series bounds, but still requires positive series digits and an existing ten-digit `accountCode` in place of `coaId`. It checks Account Code against the active posting-account lookup before enabling import, displays a cell error for missing codes, and offers maintained Cash in Bank posting accounts in the Account Code textbox dropdown while allowing manual entry. It also requires the account number when the status is Active, digits-only nonblank series values, and an end not lower than the start when both are present. Unmapped or blank import currency defaults to PHP with rate 1.00; a foreign currency still uses its exchange-rate lookup.
- Currency is required in the UI but optional in the API.
- The check template drawer (`BankCheckTemplateDrawer.tsx`, `useBankCheckTemplateDrawer.ts`) stores templates in browser `localStorage` only. There is no backend persistence; templates are per browser and are not shared.

## Regression checks and verification limits

| Spec | Covers |
| --- | --- |
| `bank-accounts.service.spec.ts` | Options with normalized filters and masking; check-number guard (receipt reuse, voucher header numbers, excluding the current draft, receipt versus issued separation, repeats within one transaction, a header repeating its own detail number); create links the selected chart account; the linkable chart account must be an active posting account. |
| `dto/create-bank-account.dto.spec.ts` | Unsupported account types are rejected. |
| `lookups/bank-accounts-lookup.service.spec.ts` | Filter normalization, masking, full masking of short numbers. |

These are mocked unit tests. There is no database test for concurrent creates, the default-bank switch, or the COA deactivation cascade.

## Known gaps and open items

- **Fixed 2026-12-10 (user decision).** Currency and exchange rate are required. `currencyCode` is required on create and import. `currencyExchangeRate` is saved by create, update and import through `BankAccountsSupportService.resolveExchangeRates`: the company base currency always saves `1`; a foreign currency needs a rate above 0 (400 `Exchange rate is required for a foreign currency bank account.`). Update applies the rule to the stored values merged with the request. In the form, the rate autofills from Multi-Currency Setup (`useTransactionCurrency().loadExchangeRate`) when the currency changes; the base currency shows 1.00 read-only and a foreign rate can be edited. Import has an Exchange Rate column that autofills once per currency when blank. A bank saved before this rule with no rate shows a blank rate, so a foreign bank must enter one on its next save. Covered by `bank-accounts.service.spec.ts`.
- **Fixed 2026-12-10.** The duplicate check on update used to receive only the request fields, so a branch-only change skipped it. It now checks the stored values merged with the request. Covered by `bank-accounts.service.spec.ts`.
- **Current Implementation.** On create, the check runs outside the transaction, and no database key stops two concurrent creates of the same bank.
- **Current Implementation.** `BankAccountsService.findOptions` and its private `maskAccountNumber` duplicate the lookup service. No route calls them; only `bank-accounts.service.spec.ts` does.
- **Current Implementation.** The series start and end are compared with `Number()`. Values longer than 15 digits lose precision.
- **Documentation Mismatch (fixed here).** The previous doc listed a "next-code orchestration" and an "account-code generation" responsibility. Bank Accounts generates no codes; it links an existing chart account.
