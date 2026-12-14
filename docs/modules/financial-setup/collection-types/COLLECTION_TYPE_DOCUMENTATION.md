# Collection Types Backend Documentation

Collection Types (`CTM`) maps receipt categories to a posting Chart of Accounts account, usually revenue. Receipt detail lines (OR, CR, AR, PVR) pick a Collection Type to decide the credit account. A type either generates its own Specific revenue account (Auto setup) or points at an existing posting account (Existing setup). The controller, services, DTOs, utilities and seeds live in `src/books/financial-setup/collection-types/`.

## Persistence and API

The Books Prisma schema at `prisma/books/models/maintenance.prisma` defines the following records.

| Record | Storage and constraints |
| --- | --- |
| `CollectionType` (`collection_types`) | Own table since 2026-12-14 (migration `20261214120000_split_disbursement_collection_types`; before, the `type = COLLECTION` rows of `default_accounts`, ids kept). Uses `revenueCoaId` (`onDelete: Restrict`). `companyId` and `name` are unique together (`collection_types_company_name_key`). `accountSetupMode` is `AUTO` (default) or `EXISTING`. Linked by id from Journal Voucher detail lines (`collection_type_id`). |
| Receipt detail lines | OR, CR and AR detail lines store their own `accountId` and account code/title snapshots (migration `20261123150000_cash_advance_type_direct_account`). A line keeps its account after the Collection Type changes, and a line can exist without a Collection Type. |

JWT-protected version 1 API under `/financial-setup/collection-types`. Every maintenance route runs with the fixed context `{ moduleCode: 'CTM' }` and reads only `collection_types`. The API still carries `type: 'COLLECTION'` (optional on create and list) so existing clients keep working.

| Endpoint | Contract and owner |
| --- | --- |
| `GET /` | Paginated list (`CollectionTypesService.findAll`). Query `GetCollectionTypeDto`: `search` (name, description or linked account code), `status`, `accountSetupMode`, `page`, `limit` (max 500), `sortBy`, `sortDirection`. Returns `{ defaultAccounts, statistics, pagination, permissions }`. Needs `CTM:view`. |
| `GET /options` | Picker options (`CollectionTypeLookupService.findCollectionOptionsForCompanyUser`). Query `CollectionTypeOptionQueryDto`: `search`, `status` (default `ACTIVE`), `includeReceiptTypes`. Returns `{ options: [{ id, type, defaultAccountName, description, status, chartAccountId, accountCode, accountTitle, accountType, accountNature }] }`. Company access only. |
| `GET /account-options` | Every active posting chart account, for Existing setup (any account type). Uses the frontend field names `accountNumber`, `accountName`, `normalBalance`, `statementSection` (default `Revenues`). Needs `CTM:view`. |
| `GET /:id` | One type with `permissions`. Needs `CTM:view`. 404 `Collection type not found.` |
| `POST /` | Create (`CreateCollectionTypeDto`). Needs `CTM:create`. |
| `PATCH /:id` | Update (partial). Needs `CTM:update`, plus `CTM:cancel` when the status changes. |
| `PATCH /:id/status` | `{ status }`. Needs `CTM:cancel` for both directions. |

There is no delete endpoint and no backend import endpoint.

### Receipt Collection Type selector

The receipt forms (`useAcknowledgementReceiptEntrySupport.ts`, `useCollectionReceiptEntrySupport.ts`, `useOfficialReceiptEntrySupport.ts`, `ProvisionalReceiptEntries.tsx`) request `GET /options?includeReceiptTypes=true`. The response then contains:

- every Disbursement Type (`type: EXPENSE`, expense account) and then every Collection Type (revenue account), each ordered by name. Disbursement Type IDs are prefixed `disbursement:` because the two tables number rows independently;
- every Sales service (`ServiceMaintenance.serviceType = SALES`) with its revenue account. Service IDs are prefixed `service:` so they never collide with template IDs; their `type` is `SERVICE`.

Status (default `ACTIVE`), soft deletion and search apply to each source. Without the flag the response holds Collection templates only. Receipt rows keep the selected name and account code and title; the receipt decides the credit direction.

## Account setup

| Mode | Create | Update |
| --- | --- | --- |
| `AUTO` (default) | Generates a Specific, posting, credit Revenue account titled with the type name, tagged `Revenue` and `Default Account Revenue Parent`, under the account tagged `Default Account Revenue Parent` (a Sub1 Revenue account). It gets the type's status. | A name change renames the generated account. Switching from Existing to Auto generates a new account. A status change sets the generated account to the same status. |
| `EXISTING` | Requires `revenueCoaId` (`Account is required when selecting an existing account.`), which must be an active, non-deleted posting account of the company (`Select an active posting account.`). | Switching from Auto needs `revenueCoaId` (`Select an existing account before changing account setup.`). The previously generated account is set to `INACTIVE` with `deletedAt` stamped. Status changes do not touch the linked account. |

The DTO accepts `expenseParentCoaId` for shape compatibility with Disbursement Types; Collection Types ignore it. There is no route to choose a different revenue parent.

## Lifecycle and business rules

- **Name.** Required after trim. Unique per company and type, case-insensitive, among non-deleted rows (409 `Collection Type Name already exists.`).
- **Type is fixed.** Only `COLLECTION` is accepted (`Collection type must be Collection.`), and it cannot change (`Collection type cannot be changed.`).
- **Status.** Inactive types are excluded from `/options` unless `status` is passed. Posted receipts keep their own account snapshots. Inactivating does not check open receipts.
- **Cash Advance refunds.** An AR, CR or OR copied from a Cash Advance refund uses the Cash Advance Type name as the line's Collection Type label and the advance account as the line account (see `docs/modules/cash-disbursements/cash-advance/CASH_ADVANCE_DOCUMENTATION.md`). That label need not be a Collection Type record.
- **Statistics.** The counters cover the company's non-deleted Collection Types. `collectionDefaultAccounts` equals the total and `expenseDefaultAccounts` is `0`.
- **Seeding.** `seed/collection-types.seed.ts` creates `Service Fees` linked by fixed account code `4010000003` (`seed/collection-type-defaults.seed.ts`). The Chart of Accounts must be seeded first.

## Permissions and access

- `CTM:view` for the list, detail and account options; `CTM:create` for create; `CTM:update` for update; `CTM:cancel` for every status change. Admin and Super Admin pass through the reserved-role bypass.
- `GET /options` checks only active-company access, because receipt forms need it.
- Types are company-wide; there is no branch scope.

## Frontend notes

Files are in `gr8bookslite-frontend/packages/src/products/books/{ui,hooks,services,validations}/financial-setup/collection-types/`.

- `CollectionTypeValidation.ts` requires the type, name and status, and an account for Existing setup.
- The import dialog (`useCollectionTypeImportDialog.ts`) saves through the create endpoint, one request per row; there is no all-or-nothing import.

## Regression checks and verification limits

| Spec | Covers |
| --- | --- |
| `collection-types.service.spec.ts` | Existing setup without an account is rejected; create with an existing revenue account; Auto setup generates a revenue account. |
| `lookups/collection-type-lookup.service.spec.ts` | Collection options with account details; Sales services and Disbursement Types only with `includeReceiptTypes`; ordinary selectors run no service query; account options. |
| `mappers/collection-type.mapper.spec.ts` | Mapping with generated account metadata. |
| `utils/collection-type-account.util.spec.ts` | Revenue parent definition, selectable account checks, code generation, generated account creation, unsupported type, linked account updates. |
| `utils/collection-type-data.util.spec.ts` | Where clauses, ordering, name, type and setup validation. |

These are mocked unit tests. No database test covers mode switching or concurrent creates.

## Known gaps and open items

- **Suspected Bug.** The seed links `Service Fees` by fixed code `4010000003`. Seeded accounts can now be moved (decision 2026-12-09), which changes their code. Re-running the seed for an existing company after such a move would not find the account. This matters only for re-seeding.
- **Current Implementation.** Switching Auto to Existing inactivates the generated revenue account; Disbursement Types leave theirs unchanged. The two modules behave differently. No documented rule says which is intended.
- **Current Implementation.** `CollectionTypeLookupService.findOptionsForCompanyUser` and `CollectionTypesService.findCollectionOptions` and `findAccountOptions` are not called by any route.
- **Documentation Mismatch (fixed here).** The previous doc said deletion is a soft delete via `deletedAt`. There is no delete route; only the generated account of an Auto type gets `deletedAt` when the type switches to Existing. The previous regression path `src/books/maintenance/collection-type/...` no longer exists; the spec is `src/books/financial-setup/collection-types/lookups/collection-type-lookup.service.spec.ts`.
