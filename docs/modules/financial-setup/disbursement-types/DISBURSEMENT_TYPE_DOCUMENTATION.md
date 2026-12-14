# Disbursement Types Backend Documentation

Disbursement Types (`DTM`) maps payout categories (for example *Office Supplies*, *Rent Expense*, *Employee Reimbursement Payable*) to a posting Chart of Accounts expense account. Disbursement transactions read the type on each detail line to pick the debit account. A type either generates its own Specific expense account (Auto setup) or points at an existing posting account (Existing setup). The controller, services, DTOs, utilities and seeds live in `src/books/financial-setup/disbursement-types/`.

## Persistence and API

The Books Prisma schema at `prisma/books/models/maintenance.prisma` defines the following records.

| Record | Storage and constraints |
| --- | --- |
| `DisbursementType` (`disbursement_types`) | Own table since 2026-12-14 (migration `20261214120000_split_disbursement_collection_types`; before, Disbursement Types were the `type = EXPENSE` rows of the shared `default_accounts` table, which is dropped). `companyId` and `name` are unique together (`disbursement_types_company_name_key`). Stores `name` (250), `description` (500), `status` (`ACTIVE`/`INACTIVE`), `accountSetupMode` (`AUTO` default, or `EXISTING`), `expenseCoaId` (`onDelete: Restrict`), user and time audit fields, and `deletedAt`. The migration kept each row's id, so existing `disbursement_type_id` values stayed valid; references to former Collection or Fixed Asset rows were cleared (the snapshot name stays). Fixed Asset types were removed for now. |
| Consumers | Detail lines of JV, PCV, RFP, CV, DV, RF, PCR, RFR, ATS and purchasing documents reference the type (`…DisbursementType` relations). `Party.employeePayableDisbursementType` selects the employee's payable account for Cash Advance reimbursement. Older `CashAdvance` rows keep a Disbursement Type snapshot; since 2026-11-23 the advance account comes from Cash Advance Type. CV and DV lines use the Journal Voucher option list but link only a Disbursement Type by id; a Collection Type or service picked there is checked by name and account and saved as the snapshot name only (2026-12-14). |

JWT-protected version 1 API under `/financial-setup/disbursement-types`. Every route runs with the fixed context `{ moduleCode: 'DTM' }` and reads only `disbursement_types`. The API still carries `type: 'EXPENSE'` (optional on create and list, always `EXPENSE` in responses) so existing clients keep working.

| Endpoint | Contract and owner |
| --- | --- |
| `GET /` | Paginated list (`DisbursementTypesService.findAll`). Query `GetDisbursementTypeDto`: `search` (name, description or linked account code), `status`, `accountSetupMode`, `page`, `limit` (max 500), `sortBy` (`name` default, `description`, `type`, `status`, `createdAt`, `updatedAt`), `sortDirection`. Returns `{ defaultAccounts, statistics, pagination, permissions }`. Needs `DTM:view`. |
| `GET /options` | Active Expense types for transaction pickers (`DisbursementTypeLookupService.findExpenseOptionsForCompanyUser`). Optional `search` (name, description, account code or title) and `status`. Returns `{ options: [{ id, type, defaultAccountName, description, status, chartAccountId, accountCode, accountTitle, accountType, accountNature }] }`. Company access only. |
| `GET /expense-parent-options` | Non-posting, active, debit Expense accounts at or under the account tagged `Default Account Expense Parent` (a Sub1 Expense account). These are the parents allowed for Auto setup. Needs `DTM:view`. |
| `GET /account-options` | Every active posting chart account, for Existing setup. The response uses the frontend field names `accountNumber`, `accountName`, `normalBalance`, `statementSection`. Needs `DTM:view`. |
| `POST /expense-sub-accounts` | Creates a chart account under an allowed expense parent (`CreateChartAccountDto`). Needs `DTM:create` and `COA:create`. No frontend screen calls it; `createDisbursementTypeExpenseSubAccount` in the frontend service is unused. |
| `GET /:id` | One type with `permissions`. Needs `DTM:view`. 404 `Disbursement type not found.` |
| `POST /` | Create (`CreateDisbursementTypeDto`). Needs `DTM:create`. |
| `PATCH /:id` | Update (`UpdateDisbursementTypeDto`, partial). Needs `DTM:update`, plus `DTM:cancel` when the status changes. |
| `PATCH /:id/status` | `{ status }`. Needs `DTM:cancel` for both activate and inactivate. |

There is no delete endpoint and no backend import endpoint.

## Account setup

| Mode | Create | Update |
| --- | --- | --- |
| `AUTO` (default) | Generates a Specific, posting, debit Expense account titled with the type name, tagged `Expenses`, under the selected `expenseParentCoaId` (must be an allowed expense parent; otherwise the mapped `Default Account Expense Parent`). Its code comes from `generateNextAccountCodeFromSiblings`. The account gets the type's status. | A name change renames the generated account. A new `expenseParentCoaId` moves the generated account and gives it a new Specific code. A status change sets the generated account to the same status. |
| `EXISTING` | Requires `expenseCoaId` (`Account is required when selecting an existing account.`), which must be an active, non-deleted posting account of the company (`Select an active posting account.`). Any account type is accepted. | A new `expenseCoaId` relinks the type. Switching from Auto to Existing needs `expenseCoaId` (`Select an existing account before changing account setup.`). Status changes do not touch the linked account. |

Switching from Existing to Auto generates a new account. Switching from Auto to Existing leaves the previously generated account in the chart unchanged.

The create message includes the generated account: `Disbursement type created successfully. Saved with Account Code - Account Title: <code> - <title>.`

## Lifecycle and business rules

- **Name.** Required after trim (`Disbursement Type Name is required.`). Unique per company and type, case-insensitive, among non-deleted rows (409 `Disbursement Type Name already exists.`). The database key also catches races.
- **Type is fixed.** A sent `type` must be `EXPENSE` (`Disbursement type must be Expense.`). A `sortBy=type` sorts by name.
- **Status.** Inactive types are excluded from `/options` unless `status` is passed. Historical documents keep their reference. Inactivating does not check whether open documents or Parties use the type.
- **Expense sub-account.** `POST /expense-sub-accounts` needs a `parentAccountId` from the allowed expense parents (`Expense parent account must be an active Expenses group account.`), a level the parent can hold (COA level rules), and a title unique under that parent (`Expense Type Name already exists under the selected parent.`). It defaults to type Expense, nature Debit, group `Expenses`, non-posting. It returns `Expense sub account created successfully. Saved with Account Code - Account Title: …`.
- **Statistics.** `totalDefaultAccounts`, `activeDefaultAccounts` and `inactiveDefaultAccounts` count the company's non-deleted Disbursement Types. `expenseDefaultAccounts` equals the total and `collectionDefaultAccounts` is `0`; both remain for the existing response shape.
- **Seeding.** `seed/disbursement-types.seed.ts` `seedCompanyDisbursementTypes` upserts the defaults in `seed/disbursement-type-defaults.seed.ts`, including `Employee Reimbursement Payable` (`EmployeeReimbursementPayableDisbursementTypeName`), `Advances To Employees`, `Advances To Suppliers`, payroll, utilities, office and travel types. The Chart of Accounts must be seeded first.

## Permissions and access

- `DTM:view` for the list, detail, expense parent options and account options; `DTM:create` for create and expense sub-accounts; `DTM:update` for update; `DTM:cancel` for every status change. Admin and Super Admin pass through the reserved-role bypass. Responses include `permissions` from `getModulePermissions(..., { includeCancel: true, includeImport: true })`.
- `GET /options` checks only active-company access, because transaction forms need it.
- Types are company-wide; there is no branch scope.

## Frontend notes

Files are in `gr8bookslite-frontend/packages/src/products/books/{ui,hooks,services,validations}/financial-setup/disbursement-types/`.

- `DisbursementTypeMaintenanceValidation.ts` requires a type, name, status and account setup. Existing setup requires an Account Title; Auto setup requires a Sub Account (expense parent). The backend falls back to the mapped parent when Auto has none.
- The import dialog (`useDisbursementTypeImportDialog.ts`) sends one `POST /` per row in parallel (`useDisbursementType.ts` `addDisbursementTypes`). An import is not atomic: rows that pass are saved even when other rows fail.
- `DisbursementTypeQuickAddDialog.tsx` lets transaction forms add a type in place.

## Regression checks and verification limits

| Spec | Covers |
| --- | --- |
| `disbursement-types.service.spec.ts` | Existing setup without an account is rejected; create with a selected existing account. |
| `lookups/disbursement-type-lookup.service.spec.ts` | Expense options with chart account details; expense parent options scoped under the system parent. |
| `mappers/disbursement-type.mapper.spec.ts` | Mapping with parent account and generated account metadata. |
| `utils/disbursement-type-account.util.spec.ts` | Parent definitions and descendant checks; generated account requests; invalid account or parent; existing account use; generated account creation; title, parent and status updates only when needed. |
| `utils/disbursement-type-data.util.spec.ts` | List and option where clauses, ordering, name, type and setup validation. |

These are mocked unit tests. No database test covers mode switching, the parent move, or concurrent creates.

## Known gaps and open items

- **Fixed 2026-12-10.** `POST /expense-sub-accounts` used to create a Chart of Accounts row with only `DTM:create`. It now also needs `COA:create` (`You do not have permission to add chart accounts.`), per the 2026-12-09 decision. Covered by `disbursement-types.service.spec.ts`.
- **Current Implementation.** The route still runs outside a transaction, so two concurrent calls can compute the same code; the database key then returns 409.
- **Suspected Bug.** Inactivating an Auto type inactivates its generated chart account directly. It does not cascade to banks or descendants the way COA deactivation does (a generated account is Specific and has no children, so only linked banks are affected).
- **Current Implementation.** Moving an Auto type to a new parent does not check that its title is unique under the new parent.
- **Current Implementation.** `DisbursementTypeLookupService.findOptionsForCompanyUser` (Expense and Collection rows together) is reachable only through `DisbursementTypesService.findOptions`, which no route calls.
- **Documentation Mismatch (fixed here).** The previous doc said names are unique per company and that create always validates an active posting account. Names are unique per company and template type. The posting-account check applies to Existing setup only; Auto setup generates the account.
