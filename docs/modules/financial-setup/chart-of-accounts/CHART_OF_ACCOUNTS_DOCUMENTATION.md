# Chart of Accounts Backend Documentation

Chart of Accounts (`COA`) is the company's account masterfile. It defines the five-level account hierarchy, the generated 10-digit account codes, the posting flag, type and nature, report metadata, and active/inactive status. Every journal-producing module and most Financial Setup modules reference its accounts. The controller, services, DTOs, code utilities and seeds live in `src/books/financial-setup/chart-of-accounts/`.

## Persistence and API

The Books Prisma schema at `prisma/books/models/maintenance.prisma` defines the following records.

| Record | Storage and constraints |
| --- | --- |
| `ChartAccount` (`chart_accounts`) | One row per account per company. `companyId` and `accountCode` are unique together (`chart_accounts_company_account_code_key`). `parentAccountId` is a self relation (`ChartAccountHierarchy`, `onDelete: Restrict`). Stores `accountCode` (VarChar 20; generated as 10 digits), `accountTitle` (250), `accountLevel`, optional `accountType`, `accountNature`, `accountGroup` (JSON array of system tags), `statementSection`, `reportAlias`, `description` (500), the flags `isPostingAccount`, `withSubsidiary`, `contraAccount` and `showTotal`, `orderNo`, `status`, `currencyCode`, and audit fields `whoCreated`, `whoModified`, `deletedAt`, `createdAt`, `updatedAt`. Indexed by parent, status, and company plus status. |
| `CompanyAccountMapping` (`company_account_mappings`) | Maps a module role to a chart account; `companyId`, `moduleCode` and `accountRole` are unique together. Written by the seed and read by modules that need a system account (tax, defaults). |
| Enums | `ChartAccountLevel` = `MAJOR`, `SUB1`, `SUB2`, `SUB3`, `SPECIFIC`. `ChartAccountType` = `ASSET`, `LIABILITY`, `EQUITY`, `REVENUE`, `EXPENSE`. `AccountNature` = `DEBIT`, `CREDIT`. `ChartAccountStatus` = `ACTIVE`, `INACTIVE`. |

`ChartAccount` is referenced by Bank Accounts, Discounts, Parties (receivable, payable and advance defaults), Default Account, Services, Item Category, Cash Advance Type, journal entry details, and the detail lines of JV, PJ, APV, OR, CR, AR, PVR, bank deposits and billing documents. Transactions store their own account code and title snapshots, so later edits do not rewrite posted documents.

JWT-protected version 1 API under `/financial-setup/chart-of-accounts`. Paths are relative to the controller `chart-of-accounts.controller.ts`.

| Endpoint | Contract and owner |
| --- | --- |
| `GET /` | Flat list for the management screen (`ChartOfAccountsService.findAll`). Query `GetChartAccountListQueryDto`: `search` (code or title, case-insensitive, max 120), `accountLevel`, `status`, `accountType`, `accountNature`, `postingOnly`, `parentAccountId`. Includes inactive accounts unless `status` is given. Ordered by code, order number, title. Returns `{ accounts }` with linked bank accounts and resolved audit user names. Each bank account includes `accountType` and `currencyExchangeRate` (null for older bank accounts) so the edit drawer shows the stored bank details. |
| `GET /tree` | The same rows nested by `parentAccountId` (`findTree`). An orphan whose parent is missing is returned as a root. |
| `GET /:id` | One account, `{ account }`. 404 `Chart account not found.` outside the active company. |
| `GET /options`, `GET /options/all-accounts` | Picker options from `ChartOfAccountsLookupService.findAllOptionsForCompanyUser`: active, non-deleted accounts only, all levels. Returns `{ accounts: [{ id, accountCode, accountTitle, accountType, accountNature, status }] }`. Both routes call the same method. |
| `GET /options/posting-accounts` | The same options with `isPostingAccount = true` forced. |
| `GET /next-code` | `GetNextChartAccountCodeQueryDto` (`accountLevel`, optional `parentAccountId`). Validates the level under the parent and returns `{ accountCode }`, the code the next create would get. Requires an active parent. |
| `POST /` | Create (`CreateChartAccountDto`). The code is always generated; a client cannot send one. Returns `{ message: 'Chart account created.', account }`. |
| `PATCH /:id` | Update (`UpdateChartAccountDto` = partial create). Moving to a new `parentAccountId` regenerates codes. Returns `{ message: 'Chart account updated.', account }`. |
| `PATCH /:id/status` | `{ status }`. Returns `Chart account activated.` or `Chart account deactivated.` |
| `POST /import/replace` | Atomically backs up the existing chart and linked setup records, removes the old chart, and inserts the uploaded chart. Requires create and update permissions. |
| `GET /import/replacements/latest` | Returns the latest un-restored chart backup for the active company. |
| `POST /import/replacements/:id/restore` | Restores the latest backup and its linked setup records if no later accounts or linked records prevent restoration. |

There is no single-account delete endpoint. The import replacement endpoint removes the prior company chart inside a transaction after saving a restorable backup.

## Account code and hierarchy

Module Settings > Chart of Accounts (`settings/chart-code-settings.ts`, stored as JSON in `module_settings` with module code `COA`) sets the code mode per company:

- **STRUCTURED** (default): codes are digits split into segments, by default 10 digits: Major (1), Sub1 (2), Sub2 (2), Sub3 (2), Specific (3). `utils/chart-account-code.util.ts` owns parsing, building, level inference and prefix rewriting; reuse it instead of string slicing.
- **CUSTOM**: users type each code (at most 20 characters). Optional `codePatterns` hold up to 5 masks per level (`9` = digit, `A` = letter, any other character as typed). When a level has masks, a created or edited code must fit one of them, `GET next-code` suggests the next code after the parent's children (`nextSiblingCode`) when it fits, and saving masks that existing codes break is refused. Without masks, any code is accepted and no code is suggested.
- **Uploaded charts (decision 2026-12-29).** Accounting Setup keeps the uploaded codes by default: the wizard calls `POST accounting-setup/chart/code-patterns`, which asks AI for the masks of each level (falling back to the distinct code shapes) and adds the shape of every code no mask fits, so every uploaded code fits. The wizard then saves CUSTOM with those masks. Chart preview and import flag codes that break the masks with `codeFormat: true`.

| Parent level | Allowed child levels |
| --- | --- |
| none | `MAJOR` only (`Only Major Account can omit a parent.`) |
| `MAJOR` | `SUB1`, `SUB2`, `SUB3`, `SPECIFIC` |
| `SUB1` | `SUB2`, `SUB3`, `SPECIFIC` |
| `SUB2` | `SUB3`, `SPECIFIC` |
| `SUB3` | `SPECIFIC` |
| `SPECIFIC` | none |

- **Generation.** `generateNextAccountCodeFromSiblings` copies the parent's segments and fills the first unused positive sequence among siblings of the same parent and level, so gaps are reused. Maximums: Major 9, Sub levels 99, Specific 999. A full level returns 400 `No account code is available at this level.`
- **Uniqueness.** The code is unique per company (database key; a race returns 409 `A chart account with this code already exists.`). The title is unique per parent, case-insensitive after trim (409 `An account with this title already exists under the selected parent.`). The same title may exist under different parents.
- **Level is fixed.** Changing `accountLevel` on update returns 400 `Account level cannot be changed after the account is created.`

## Lifecycle and status rules (decision 2026-12-09)

1. **Create.** Requires an active parent unless the level is `MAJOR`. Status defaults to `ACTIVE`. Creating with `INACTIVE` also stamps `deletedAt`. Chart of Accounts creates plain accounts only, Cash in Banks included; it never creates a Bank Accounts record.
2. **Edit.** Seeded accounts (`whoCreated` null, reported as `isSystemDefault`) can be edited, moved and deactivated like user-created accounts. Editing an account never changes a linked `BankAccount`.
3. **Move.** Changing the parent runs inside one transaction: the new parent must be active, cannot be the account itself (`An account cannot be its own parent.`) or one of its descendants (`An account cannot be moved under its own child account.`), and must accept the account's level. The account gets a newly generated code, and every descendant's code prefix is rewritten with `replaceChartAccountCodePrefix`. Posted transactions keep their `accountCodeSnapshot`. Bank links do not restrict moves.
4. **Deactivate.** Deactivates the account and every active descendant (breadth-first walk of `parentAccountId`), stamps `deletedAt`, and sets every `BankAccount` linked to any of those accounts to `INACTIVE`. The frontend warns with the number of active children before it calls the endpoint.
5. **Activate.** Activates only that account and clears `deletedAt`. It fails with `Activate the parent account first.` while the parent is inactive. Linked bank accounts are not reactivated and no linked bank is required.

`deletedAt` doubles as the inactive marker for option lookups; nothing hard-deletes chart accounts through this API.

## Business rules

- **Posting flag.** `isPostingAccount` marks accounts that may receive journal lines. Option pickers in transactions use `options/posting-accounts`. The backend stores the flag for any level; the frontend allows it only on `SPECIFIC` accounts (see Frontend notes).
- **Account groups.** `accountGroup` holds system tags from `SystemAccountGroupTags` in `utils/system-account-groups.util.ts` (for example `Cash in Bank`, `Default Account Expense Parent`, `Parties Default Employee Advance Account`, tax account tags). Other modules find their parent or default account by tag and required level through `SystemAccountGroups`, not by fixed code. The DTO accepts a string or a string array; blanks are dropped.
- **Currency.** `currencyCode` is optional and normalized by `cleanCurrencyCode`. When set, a linked bank account must use the same currency to be activated (`ChartAccountBankSyncService.validateCurrencyMatchOrThrow`).
- **Bank link rules.** `services/chart-account-bank-sync.service.ts` is used by Bank Accounts, not by COA writes. It allows any active posting account to back a bank (it no longer has to sit under Cash in Banks). See `docs/agents/modules/bank-master/coa_bank_masterfile_sync_rules.md`.
- **Seeding.** `seed/chart-of-accounts.seed.ts` `seedCompanyChartAccountDefaults` runs during company provisioning (`src/books/company-provisioning/books-company-provisioning.service.ts` and `prisma/company-bootstrap/company-bootstrap.registry.ts`). It loads the standard chart in `seed/chart-of-accounts-defaults.seed.ts`, applies group tags, writes `CompanyAccountMapping` rows for tax roles and clears legacy item category tags. Seeded rows have no `whoCreated`.

## Permissions and access (decision 2026-12-09)

- Create needs `COA:create`; update and status change need `COA:update` (`ensureModuleAction` in `authorizeManage`). Admin and Super Admin pass through the reserved-role bypass.
- Option reads (`/options`, `/options/all-accounts`, `/options/posting-accounts`) check only active-company access (`CoreLookupService.assertCompanyAccess`). This is intentional: every transaction module needs account pickers.
- Management reads also need a module view permission (`assertCanViewChartAccounts`, 403 `You do not have permission to view the chart of accounts.`): `/` and `/:id` need `COA:view`; `/tree` needs view on `COA`, `CV` or `DV`; `/next-code` needs view on `COA` or `SM`. This closes direct access after a user's Chart of Accounts access is removed.
- Chart accounts are company-wide; there is no branch scope.

## Frontend notes

Screens and hooks are in `gr8bookslite-frontend/packages/src/products/books/{ui,hooks,services,validations,data}/financial-setup/chart-of-accounts/`; the route is `gr8bookslite-frontend/app/books/financial-setup/chart-of-accounts/page.tsx`.

- Page actions use `HasAuthProfileModulePermission(profile, 'COA', action)` for create, update and export. Every quick-add "Add Account Title" from another module (`useChartAccountQuickAdd`, `useCashAdvanceTypeAdvanceAccount`) needs `COA:create`.
- `ChartOfAccountsValidation.ts` requires account type, statement section, account level, normal balance, status and title, and a parent for every non-Major level. It checks the duplicate title under the same parent before submit and shows the backend message `An account with this title already exists under the selected parent.`
- The Posting Account checkbox is enabled only for `SPECIFIC` accounts, and a new Specific child defaults to posting.
- A quick add from a posting-account picker (`postingAccountType`: Fund Account ASSET, Cash Over REVENUE, Cash Short EXPENSE) prefills type, section, nature and Specific level. A parent that cannot hold a Specific account is rejected in the form (decision 2026-12-02).

## Regression checks and verification limits

| Spec | Covers |
| --- | --- |
| `chart-of-accounts.service.spec.ts` | Title uniqueness under a parent; editing a seeded account; moving an account and rewriting descendant codes; creating a plain account without a bank; activating without a bank; deactivating descendants; activating only the parent and blocking a child under an inactive parent; module view permission on management reads. |
| `utils/chart-account-code.util.spec.ts` | Code parsing and rejection, level inference, gap-filling generation per level, allowed child levels, descendant prefix rewrite. |
| `lookups/chart-of-accounts-lookup.service.spec.ts` | Filter parsing, search trim, ID mapping, posting-only and all-account variants. |
| `seed/chart-of-accounts-system-groups.seed.spec.ts` | The sales creditable withholding tax maps to the receivable (asset) account. |

These are mocked unit tests. No database or browser test covers a move with many descendants, concurrent creates under one parent, or the bank-account cascade on deactivation.

## Known gaps and open items

- **Suspected Bug (open since 2026-12-09).** Seeded accounts can now be moved or deactivated, but some code still finds system accounts by fixed code: `bank-deposit.service.ts` falls back to `accountCode '1010101000'` (Cash on Hand parent), and `cash-voucher.service.ts` falls back to `'1010101001'` or the `10101` prefix. A moved account breaks these fallbacks; they should use `accountGroup` tags or `CompanyAccountMapping`.
- **Suspected Bug.** Deactivation does not check whether the account or a descendant is used by open transactions, defaults, Parties, Services, Item Categories or Cash Advance Types. Those records keep pointing at an inactive account. No rule says whether this should be blocked; it needs a decision.
- **Current Implementation.** Backend accepts `isPostingAccount = true` on non-Specific levels and does not require `accountType`, `accountNature` or `statementSection`; only the frontend enforces them. Direct API callers can store accounts the UI cannot.
- **Current Implementation.** `GET /options` and `GET /options/all-accounts` are identical. `ChartOfAccountsService.findPostingAccountOptions` and `findAllAccountOptions` are not called by any route (the lookup service serves them).
- **Documentation Mismatch (fixed here).** The previous doc said status updates "coordinate with bank-account sync". Deactivation updates `bankAccount` rows directly; `ChartAccountBankSyncService` is used only by Bank Accounts activation.

## Spreadsheet import and restore

`POST /import/replace` accepts the validated, ordered upload rows and replaces the company chart in one Books transaction. It never compares uploaded levels with maintained accounts. The service snapshots the old chart and directly linked setup rows in `chart_account_replacement_backups`, clears nullable setup account references, removes linked mappings, banks, services, discounts, and funds, deletes the old hierarchy from leaves upward, then inserts every uploaded account with its uploaded Account Code. An uploaded Inactive account is saved with status INACTIVE and no `deletedAt`; `deletedAt` marks a deleted account, which every list hides (fixed 2026-12-18: inactive rows had been saved as deleted). Codes are required, unique within the upload, and at most 20 characters to match the database column. Any error rolls the entire operation back. The upload contains parent row indexes; a parent must appear before its child and have the same account type. The endpoint requires both `COA:create` and `COA:update`.

The service checks every database foreign key to old chart accounts, and every foreign key to setup rows that must be removed. If a transaction or another non-setup record references any of them, replacement returns a conflict before the backup or chart is changed. This prevents losing posted or in-progress transaction links. A linked setup record that cannot be safely removed also blocks the replacement; no rows are saved in that case. Current direct setup handling covers company account mappings, bank accounts, services (revenue and expense accounts), discounts, funds, parties, cash advance types, item categories, disbursement types, collection types, and credit and debit types. Accounting Setup Finish creates the last three on the chart, so a finished setup no longer blocks replacement: the types are kept and their account is cleared for the user to pick again, and restore puts the account back (user decision 2026-12-18). Party bank defaults are cleared before linked banks are removed.

`GET /import/replacements/latest` returns the newest un-restored backup. `POST /import/replacements/:id/restore` restores its old chart with original IDs and linked setup rows, using the same transaction and company lock. Restore is allowed only for the latest un-restored backup and when no extra chart accounts or linked records were added after replacement. This guard avoids silently deleting later work. Restore requires `COA:update`.

Replacement and restore take a company advisory transaction lock through Prisma's execution raw API. A row-returning raw query is unsuitable for PostgreSQL's void-returning advisory lock. All replacement endpoints check that the `chart_account_replacement_backups` migration has been applied and return a service-unavailable message if storage is missing. The focused service test covers both conditions.

The linked setup SQL uses physical database column names. In particular, `Fund.cashOverAccountId` maps to `funds.cash_over_short_account_id`; querying `cash_over_account_id` causes a PostgreSQL error before replacement can begin. The replacement test checks every configured setup table and column against the generated Books Prisma schema. The old `default_accounts` table was dropped on 2026-12-14 (split into disbursement and collection types) but stayed in the list, so every replacement failed while saving the restore point; it is removed, and the test no longer skips any table (fixed 2026-12-18).

Unexpected replacement database failures include the failed stage in the API response and are logged with the underlying exception. The transaction rolls back, so the previous chart remains intact.

Frontend preview validation still checks only uploaded rows. Account Code identifies uploaded parent rows and is persisted unchanged except for surrounding whitespace. Later duplicate codes or titles are skipped, with children of skipped rows redirected to the retained account. The frontend sends all included rows to the replacement endpoint in one request and reports a single success or failure. It exposes Restore previous chart in the COA header while a backup is available.
