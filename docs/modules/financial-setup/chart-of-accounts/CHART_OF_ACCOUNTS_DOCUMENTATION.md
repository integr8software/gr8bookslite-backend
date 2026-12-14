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
| `GET /` | Flat list for the management screen (`ChartOfAccountsService.findAll`). Query `GetChartAccountListQueryDto`: `search` (code or title, case-insensitive, max 120), `accountLevel`, `status`, `accountType`, `accountNature`, `postingOnly`, `parentAccountId`. Includes inactive accounts unless `status` is given. Ordered by code, order number, title. Returns `{ accounts }` with linked bank accounts and resolved audit user names. |
| `GET /tree` | The same rows nested by `parentAccountId` (`findTree`). An orphan whose parent is missing is returned as a root. |
| `GET /:id` | One account, `{ account }`. 404 `Chart account not found.` outside the active company. |
| `GET /options`, `GET /options/all-accounts` | Picker options from `ChartOfAccountsLookupService.findAllOptionsForCompanyUser`: active, non-deleted accounts only, all levels. Returns `{ accounts: [{ id, accountCode, accountTitle, accountType, accountNature, status }] }`. Both routes call the same method. |
| `GET /options/posting-accounts` | The same options with `isPostingAccount = true` forced. |
| `GET /next-code` | `GetNextChartAccountCodeQueryDto` (`accountLevel`, optional `parentAccountId`, `accountType` for a Major, `subGroupName` for a Sub Account 1). Validates the level under the parent and returns `{ accountCode, editable }`. `accountCode` is the suggested code (empty in `CUSTOM` mode, or for a Major without a type). `editable` is true in `CUSTOM` mode or when `allowCodeOverride` is on. Requires an active parent. |
| `POST /` | Create (`CreateChartAccountDto`; `accountType`, `accountNature` and `statementSection` are required). `STRUCTURED` with override off: the sent `accountCode` is ignored and the code is generated. Override on: a sent code is validated, otherwise generated. `CUSTOM`: the code is required. Returns `{ message: 'Chart account created.', account }`. |
| `PATCH /:id` | Update (`UpdateChartAccountDto` = partial create). Moving to a new `parentAccountId` regenerates codes. Returns `{ message: 'Chart account updated.', account }`. |
| `PATCH /:id/status` | `{ status }`. Returns `Chart account activated.` or `Chart account deactivated.` |
| `DELETE /:id` | Soft delete (decision 2026-12-12): sets `deletedAt` and `INACTIVE`. Refused with `This account cannot be deleted because it is used (...). Deactivate it instead.` when any relation of `ChartAccount` points at it (`ChartAccountUsageCount`: non-deleted children, bank accounts, mappings, parties, defaults, transactions and others). Returns `{ message: 'Chart account deleted.' }`. |

**`deletedAt` (decision 2026-12-12).** `deletedAt` marks a soft delete only; deactivation no longer stamps it (migration `20261212090000_chart_accounts_deleted_at_soft_delete` clears it on inactive rows). List, tree, detail, title uniqueness and the settings guard skip deleted rows. Code generation still sees them: a deleted code stays reserved by the unique key.

## Account code and hierarchy

**Code settings (decision 2026-12-12, replaces 2026-12-11).** Module Settings > Chart of Accounts (`ModuleSetting`, module `COA`, company level) stores the code format. `settings/chart-code-settings.ts` owns the type, defaults (`DefaultChartCodeSettings`), merge (`toChartCodeSettings`) and cross-field checks (`assertValidCodeSettings`). `PUT system-administration/module-settings/chart-of-accounts` saves it; `GET system-administration/module-settings` returns it as `chartOfAccounts`.

| Setting | Default | Rule |
| --- | --- | --- |
| `codeMode` | `STRUCTURED` | `STRUCTURED`: codes follow the format. `CUSTOM`: users type any code up to 20 characters (uploaded charts); a move keeps codes. |
| `segmentDigits` | Major 1, Sub1 2, Sub2 2, Sub3 2, Specific 3 | Major 1-2, Sub1 1-4, Sub2 and Sub3 0-4 (0 = level not used; Sub1 then holds the next used level or Specific), Specific 1-5. |
| `typePrefixes` | ASSET 1, LIABILITY 2, EQUITY 3, REVENUE 4, EXPENSE 5 and 6 | The Major numbers each type may use; a number belongs to one type. A Major's code is the first unused number of its type. |
| `subGroups` | none | `{ accountType, name, from, to }`: named Sub Account 1 ranges, no overlap or repeated name per type. When a type has ranges, a Sub Account 1 code must fall in one, and the suggestion uses the chosen (`subGroupName`) or first range with a free number. |
| `separator` | none | `''`, `-` or `.`. Display only; codes are stored as digits. |
| `allowCodeOverride` | false | Off: the code field is read-only and the backend always uses the suggested code; a code edit is refused. On: users may edit the code; it is validated. |
| `numberingStep` | 1 | 1, 5 or 10: the gap between suggested numbers. |
| `reuseGaps` | true | True: the first free number. False: after the highest number used at that level. |

- **Validation.** `validateAccountCode` (in `utils/chart-account-code.util.ts`) checks a `STRUCTURED` code: digits only and the full length, the parent's parts, zeros after the account's own part, a non-zero own part, a Major number of the account's type, and the sub-group range. A child must have its parent's type (`Account type must match the parent account (<type>).`). Only a Specific account can be a posting account.
- **Saving the format.** Saving `STRUCTURED` is refused while any non-deleted account breaks the new format: `N account(s) do not match the new code format, for example <code>: <reason>`. `CUSTOM` saves without the check.
- **Accounting Setup (decision 2026-12-12).** Only Module Settings > Chart of Accounts changes the format; Accounting Setup reads it and never writes it. In `STRUCTURED`, the standard chart is refused when any of its rows breaks the format (`The standard chart does not fit the Chart of Accounts code format in Module Settings, for example <code>: <reason>`), and an upload returns a row failure for each code that breaks it, saving nothing. In `CUSTOM` both are accepted as they are. To upload a chart with its own codes, set `CUSTOM` first. Every standard chart row fits the default format; `accounting-setup.service.spec.ts` asserts it. Ten rows were renumbered for this on 2026-12-12: Time Deposit `1010106000`, Capital Stock `3020000000`, Other Income `6800000000` (now a Sub Account 1 group) with `6800000001`-`6800000002`, Other Expenses `6900000000` (now Sub Account 1) with `6900000001`-`6900000004`. Companies seeded before that keep the old codes.
- **Other generators.** Discounts and Item Categories read the format with `readChartCodeSettings` inside their transaction. A child under a parent whose code does not fit the format gets `<parent code>-001`, `-002` and so on.

The default layout splits 10 digits into Major (1), Sub1 (2), Sub2 (2), Sub3 (2) and Specific (3). `utils/chart-account-code.util.ts` owns parsing, building, level inference and prefix rewriting for any layout; reuse it instead of string slicing.

| Parent level | Allowed child levels |
| --- | --- |
| none | `MAJOR` only (`Only Major Account can omit a parent.`) |
| `MAJOR` | `SUB1` |
| `SUB1` | `SUB2`, `SPECIFIC` |
| `SUB2` | `SUB3`, `SPECIFIC` |
| `SUB3` | `SPECIFIC` |
| `SPECIFIC` | none |

- **Generation.** `generateNextAccountCodeFromSiblings` copies the parent's segments and picks the next number among siblings of the same parent and level, using `numberingStep`, `reuseGaps`, the type numbers (Major) and sub-groups (Sub1). The maximum per level is the largest number its digits hold. A full level returns 400 `No account code is available at this level.`
- **Uniqueness.** The code is unique per company (database key; a race returns 409 `A chart account with this code already exists.`). The title is unique per parent, case-insensitive after trim (409 `An account with this title already exists under the selected parent.`). The same title may exist under different parents.
- **Level is fixed.** Changing `accountLevel` on update returns 400 `Account level cannot be changed after the account is created.`

## Lifecycle and status rules (decision 2026-12-09)

1. **Create.** Requires an active parent unless the level is `MAJOR`. Status defaults to `ACTIVE`. Creating with `INACTIVE` also stamps `deletedAt`. Chart of Accounts creates plain accounts only, Cash in Banks included; it never creates a Bank Accounts record.
2. **Edit.** Seeded accounts (`whoCreated` null, reported as `isSystemDefault`) can be edited, moved and deactivated like user-created accounts. Editing an account never changes a linked `BankAccount`.
3. **Code edit.** Allowed only in `CUSTOM` mode or with `allowCodeOverride`. A `STRUCTURED` edit is validated and rewrites every descendant's prefix. A code edit and a parent change cannot be in the same save.
4. **Move.** Changing the parent runs inside one transaction: the new parent must be active, cannot be the account itself (`An account cannot be its own parent.`) or one of its descendants (`An account cannot be moved under its own child account.`), and must accept the account's level and have the account's type. The account gets a newly generated code, and every descendant's code prefix is rewritten with `replaceChartAccountCodePrefix`. Posted transactions keep their `accountCodeSnapshot`. Bank links do not restrict moves.
5. **Deactivate.** Deactivates the account and every active descendant (breadth-first walk of `parentAccountId`) and sets every `BankAccount` linked to any of those accounts to `INACTIVE`. The frontend warns with the number of active children before it calls the endpoint.
6. **Activate.** Activates only that account. It fails with `Activate the parent account first.` while the parent is inactive. Linked bank accounts are not reactivated and no linked bank is required.

Nothing hard-deletes chart accounts through this API; see `DELETE /:id`.

## Business rules

- **Posting flag.** `isPostingAccount` marks accounts that may receive journal lines. Option pickers in transactions use `options/posting-accounts`. The backend stores the flag for any level; the frontend allows it only on `SPECIFIC` accounts (see Frontend notes).
- **Default Accounts (decision 2026-12-11).** Modules find their system accounts only through `CompanyAccountMapping` rows. Each row maps one role from the catalog `StandardDefaultAccountMappings` (`seed/chart-of-accounts-system-groups.seed.ts`) to an account. A catalog entry has a label, a section, an account type (or any type for tax roles), posting or group usage, and a required flag. `findSystemAccountGroupOrThrow` (`utils/system-account-groups.util.ts`) reads the mapping and checks that the account is active, of the right type, and posting or group. Otherwise it fails with `Set a valid <label> account in Default Accounts.` Users change mappings on the **Default Accounts** screen (module `DFA`; the tax roles are its Tax section since decision 2026-12-14, which removed the separate Tax Account Defaults module `TAD`), through `GET`/`PUT financial-setup/account-defaults` (`src/books/financial-setup/account-defaults/`). Parties, Bank Deposit (Cash on Hand Group) and the Services revenue options read the mappings too. No fixed account codes or tags are read at runtime.
- **Account groups.** `accountGroup` tags from `SystemAccountGroupTags` are still written by the standard seed. They are display data; no lookup reads them.
- **Currency.** `currencyCode` is optional and normalized by `cleanCurrencyCode`. When set, a linked bank account must use the same currency to be activated (`ChartAccountBankSyncService.validateCurrencyMatchOrThrow`).
- **Bank link rules.** `services/chart-account-bank-sync.service.ts` is used by Bank Accounts, not by COA writes. It allows any active posting account to back a bank (it no longer has to sit under Cash in Banks). See `docs/agents/modules/bank-master/coa_bank_masterfile_sync_rules.md`.
- **Seeding (decision 2026-12-11).** Company provisioning no longer seeds the chart. The company chooses on the **Accounting Setup** page. Accounting Setup is its own Books area, not part of Financial Setup (decision 2026-12-14): `src/books/accounting-setup/`, API `/api/v1/accounting-setup/*`, frontend route `/books/accounting-setup`:
  - **Standard chart (decision 2026-12-14):** `POST accounting-setup/standard` runs `seedCompanyStandardChart`: the chart and every Default Accounts mapping, tax roles included (`skipDuplicates` keeps a company's own choices). The user then reviews Default Accounts (one step, tax roles included) and, on the review step, ticks the default record groups to seed (`GET accounting-setup/standard/records` lists them): services, disbursement types, cash advance types, collection types, item categories, discounts. `POST accounting-setup/complete` with `standardRecordGroups` seeds those groups (`seedStandardRecordGroups`). Optional `excludedStandardRecords` (`{ group, name }`) leaves single records out (user request 2026-12-14); each group seeder takes a `skip` set, and a name the group does not seed is refused with 400. An item category name is top-level, so skipping it skips its branch. Cash advance types need disbursement types, which hold the Advances To Employees account, so Finish also refuses Cash Advance Types when that disbursement type is excluded. Credit & Debit Types are a record group too (`CREDIT_DEBIT_TYPES`, names `"<memoType> (<memoKind>)"`, see `creditDebitTypeLabel`). Decision 2026-12-14: company provisioning no longer seeds them; the standard chart seeds the ticked ones at Finish, and an own chart's Finish seeds all of them (they do not post to the chart). The `credit-debit-types` repair entry in `company-bootstrap.registry.ts` still reports them missing for a company that has not finished setup.
  - **Own chart (AI workbook import, decision 2026-12-14):** the user uploads any `.xlsx`, such as a legacy export. Steps: chart, Default Accounts (tax roles included), records, Bank Accounts, Parties, finish. Every save is previewed first.
    1. `POST accounting-setup/workbook/analyze` gets each sheet's headers, at most 5 sample rows and the distinct values of columns with at most 25 of them; full party or account lists are never sent to AI. Gemini returns each sheet's kind (`CHART_OF_ACCOUNTS`, `BANK_ACCOUNTS`, `PARTIES`, `RECORDS`, `UNUSED`), column per field and file value to our value. `sanitizeWorkbookMapping` keeps only known kinds, fields, headers and allowed values. Without `GEMINI_API_KEY`, or when the call fails, `mapWorkbookByHeaders` matches header names to our labels and aliases (`utils/workbook-mapping.util.ts`).
    2. `POST accounting-setup/chart/preview` applies the mapping (`utils/chart-workbook-transform.util.ts`) and returns the rows, `addedRowNumbers` and failures, saving nothing. Without a parent column, an account's parent is the deepest grouping account whose code, with trailing zeros removed, starts its code. Without a level column, levels follow the tree (posting accounts are Specific). A blank type is taken from the nearest parent; a blank nature follows the type. **Added groups (decision 2026-12-14):** a Specific account directly under a Major is not allowed, so `addMissingSubGroups` adds one Sub Account 1 per such Major and moves those accounts under it. Options `groups`: `titleTemplate` (`{title}` is the major's title, default `{title} - General`), `codeMode` `NEXT_FREE` (the major's first trailing zero becomes the highest unused digit, 5000000 to 5900000) or `SUFFIX` (major code plus `codeSuffix`, default `-G`); a number is appended when a code is taken. The group takes the major's type, nature, section and status. The user can still edit any code or title in the preview.
    3. `POST accounting-setup/import` takes up to 2000 rows, all or nothing, and keeps the uploaded codes. Problems come back as `{ row, message }`. `status` (`ACTIVE`/`INACTIVE`, blank `ACTIVE`) is saved, so inactive accounts stay inactive and cannot be chosen as defaults. An active account under an inactive parent is refused (`Parent <code> is inactive. …`). The `/api/v1/financial-setup/accounting-setup` routes accept JSON bodies up to 5mb (`src/app.setup.ts`); the 100kb default fits only about 300 rows.
    4. `POST accounting-setup/recommendations` suggests mappings and records. It uses Gemini when `GEMINI_API_KEY` is set, otherwise the accounts' group tags (titles are never matched). Every suggestion is checked against the role rules.
    5. `POST accounting-setup/records/analyze` sorts the user's own list (up to 100 rows) into disbursement types, collection types and services on posting accounts of the right type. Without AI, a row's account is the cell matching a posting account code or title; Expense rows become disbursement types, Revenue rows services.
    6. Bank accounts and parties are saved by their own modules' `POST bank-accounts/import` and `POST parties/import`; the frontend opens their import previews filled from the workbook, inactive records included with their status.
    7. `POST accounting-setup/complete` saves the mappings, requires every required role, and creates the selected records through each module's own create.
  - **Start over (decision 2026-12-14):** `POST accounting-setup/reset` deletes the company's account mappings and chart accounts in one transaction, then closes the `ACCOUNTING_SETUP` layer, so the company can choose a chart again. It is refused once setup is COMPLETE. When another record already uses an account, for example imported bank accounts, parties or transactions, the `Restrict` foreign key rolls everything back and the user is told to remove those records first.
  - **Draft (decision 2026-12-14):** there is one Chart of Accounts table. While setup is open, the open flag is what marks the chart as a draft, and Books stays closed.
    - `GET` and `PUT accounting-setup/draft` keep the wizard's unsaved work in the same `ACCOUNTING_SETUP` row as `draft` and `draftSavedAt`: the step, the workbook preview before "Save chart", record picks and record groups. The flag, path and draft are written as one merged row (`writeSetup`).
    - The draft is UI state only. Every save still goes through the endpoints above.
    - Saving is refused once setup is COMPLETE, and for a draft over 4 MB.
    - Finish and Start over clear the draft.
  - **Status (decision 2026-12-14):** `GET accounting-setup/status`: `NOT_STARTED` means no accounts; `IN_PROGRESS` means required roles are unset or setup is still open; otherwise `COMPLETE`. Choosing a chart (`standard` or `import`) opens setup with the Module Settings layer `ACCOUNTING_SETUP` = `{ inProgress: true, path }`, and `complete` closes it. Companies without that layer (set up before it existed) follow the role rule alone. `setupPath` (`STANDARD`, `OWN` or null) lets the wizard resume. The Books layout shows no sidebar and sends users to the setup page until it is `COMPLETE`.
  - **Existing companies:** run `pnpm db:backfill-account-role-mappings:<env>` (`scripts/books/backfill-account-role-mappings.ts`). It maps each role by its tag (current or pre-`aa755fd1` name), then by the standard code, and reports roles it cannot resolve.

## Permissions and access (decision 2026-12-09)

- Create needs `COA:create`; update, status change and delete need `COA:update` (there is no delete action for master files) (`ensureModuleAction` in `authorizeManage`). Admin and Super Admin pass through the reserved-role bypass.
- Reads (`/`, `/tree`, `/:id`, options, `/next-code`) check only active-company access (`CoreLookupService.assertCompanyAccess`). This is intentional: every transaction module needs account pickers.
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
| `chart-of-accounts.service.spec.ts` | Suggested code used while override is off; typed code validated while override is on; code edit refused while override is off; type must match the parent; posting only on Specific; soft delete refused when used. Title uniqueness under a parent; editing a seeded account; moving an account and rewriting descendant codes; creating a plain account without a bank; activating without a bank; deactivating descendants; activating only the parent and blocking a child under an inactive parent. |
| `utils/chart-account-code.util.spec.ts` | Code parsing and rejection, level inference, gap-filling generation per level, allowed child levels, descendant prefix rewrite; layouts without Sub2/Sub3, type numbers, sub-group ranges, step and gap reuse, `validateAccountCode` reasons. |
| `settings/chart-of-accounts-settings.service.spec.ts` | Level digit limits, type numbers used twice or too big, overlapping sub-groups; save refused while existing codes break the format; `CUSTOM` saves without the check. |
| `lookups/chart-of-accounts-lookup.service.spec.ts` | Filter parsing, search trim, ID mapping, posting-only and all-account variants. |
| `seed/chart-of-accounts-system-groups.seed.spec.ts` | The sales creditable withholding tax maps to the receivable (asset) account. |

These are mocked unit tests. No database or browser test covers a move with many descendants, concurrent creates under one parent, or the bank-account cascade on deactivation.

## Known gaps and open items

- **Resolved 2026-12-11.** Bank Deposit no longer falls back to `1010101000`. Parties no longer fall back to tags or seed codes. The Cash Voucher reads the seeded `CV:CASH_ON_HAND` mapping first and keeps the title fallback (decision 2026-12-10).
- **Open.** Cash and Disbursement Voucher mappers still detect generated lines by account title (`Input VAT`, `Cash in Bank` and others). Own charts with other titles are not detected.
- **Open.** The frontend tree treats codes ending in `000` as group accounts (`ChartOfAccountsTree.ts` `isSpecificAccountNumber`), which does not hold for uploaded codes.
- **Suspected Bug.** TXM `WITHHOLDING_VATABLE_TAX_ACCOUNT` (Creditable Withholding VAT) is seeded to the liability `2010002009`.
- **Suspected Bug.** Deactivation does not check whether the account or a descendant is used by open transactions, defaults, Parties, Services, Item Categories or Cash Advance Types. Those records keep pointing at an inactive account. No rule says whether this should be blocked; it needs a decision.
- **Resolved 2026-12-12.** The backend now requires `accountType`, `accountNature` and `statementSection` on create and refuses posting on non-Specific levels.
- **Current Implementation.** `GET /options` and `GET /options/all-accounts` are identical. `ChartOfAccountsService.findPostingAccountOptions` and `findAllAccountOptions` are not called by any route (the lookup service serves them).
- **Documentation Mismatch (fixed here).** The previous doc said status updates "coordinate with bank-account sync". Deactivation updates `bankAccount` rows directly; `ChartAccountBankSyncService` is used only by Bank Accounts activation.
