# Parties

Parties (module code `PM`) is the company's master list of counterparties: vendors, customers, employees and members. One party can hold several types at once. Transactions read a party's identity, addresses, contact details, tax defaults, payment defaults and accounting accounts from here. Cash Advance also reads the employee's cash advance limit.

The backend owner is `src/books/parties/`. The frontend owner is `gr8bookslite-frontend` `packages/src/products/books/{ui,hooks,services,data,types,constants,validations}/parties/`, with routes `app/books/parties/{page,add,edit/[recordId],view/[recordId]}`. The API base path is `/api/v1/parties`. The database layer keeps its old names (model `Party`, table `parties`, module code `PM`), per the NEO rename decision of 2026-12-09.

## Persistence and API

### Models (`prisma/books/models/maintenance.prisma`)

| Model | Notes |
|---|---|
| `Party` (`parties`) | One row per party per company. `companyId` + `partyCodeNo` is unique (`parties_company_code_key`). `companyId` + `userId` is also unique (`parties_company_user_key`), so a Core user links to at most one party per company. The model stores the following, grouped by purpose. |
| `PartyAddress` (`party_addresses`) | Child of `Party` (`onDelete: Cascade`). Fields: `addressName` (120), `addressLine1`, `addressLine2` (255 each), PSGC names and codes for barangay, city/municipality, province and region, and the flags `isBilling`, `isBuilding`, `isDefault`, `isDelivery`, `isForeign`, `isHome`. Reads order addresses by `isDefault desc, id asc`, so the first address is the default. |
| `PartyEntityType` (`party_entity_types`) | Global catalog (not per company). `name` is unique. Also stores `classification`, `isGovernment` and `sortOrder`, plus a `status` field. Only `NON_INDIVIDUAL` parties use it. `isGovernment` controls which government tax defaults are kept. |

What a `Party` row stores:

- **Identity:** `partyCodeNo` (80), `classification` (`INDIVIDUAL` / `NON_INDIVIDUAL`), `partyTypes` (`PartyType[]`: `VENDOR`, `CUSTOMER`, `EMPLOYEE`, `MEMBER`), `status` (`ACTIVE` / `INACTIVE`) and `partyEntityTypeId`.
- **Names:** `partyName` and `tradeName` for non-individuals. `firstName`, `middleName`, `lastName`, `suffixName` and `honorific` for individuals.
- **Personal fields:** `gender`, `civilStatus`, `nationality` and `memberRegistrationDate`.
- **Accounting:** `defaultReceivableAccountId`, `customerAdvanceAccountId`, `defaultPayableAccountId` and `vendorAdvanceAccountId`, each a link to `ChartAccount` (`Restrict`). `employeePayableDisbursementTypeId` is a link to a Disbursement Type (`DisbursementType`, `Restrict`), not to a chart account. `purchaseType` is JSONB holding `Goods`, `Services` or `Assets`. `cashAdvanceLimit` is Decimal 18,2.
- **Defaults:** `termId`, `defaultResponsibilityCenterId`, `defaultPaymentTypeId` and `defaultBankAccountId` (each `SetNull`), plus free-text `defaultBank` and `defaultBankAccountNo`.
- **Tax:** `tin` (20), `atcCode`, `defaultTaxTreatment` (`Gross Up`, `Inclusive` or `None`) and seven tax-default source keys:
  - purchase: Input VAT, EWT, FWT and WVAT;
  - sales: Output VAT, CWT and WVAT.
- **Contact:** `contactPerson`, `email`, `contactNo` and `landline`.
- **System flags:** `isCompanyParty` marks the tenant's own party. `userId` and `pendingUserVerification` are set by Core user provisioning.
- **Audit and deletion:** audit user IDs, timestamps and `deletedAt`.

### Endpoints (`parties.controller.ts`)

| Route | Service | Behavior |
|---|---|---|
| `GET /` | `PartiesService.findAll` | Paginated list. Query `GetPartyListQueryDto`: `query` or `search`, `classification`, `partyType`, `status`, `page`, `pageSize` or `limit` (max 500), `sortBy`, `sortDirection`. Search covers code, the name fields, TIN, contact fields and address text. Returns `{ parties, totalRows, statistics, pagination, permissions }`. Statistics are total, active, inactive, individual, non-individual and multi-type counts. Needs `PM:view`. |
| `GET /accounting-options` | `PartyLookupService.findAccountingOptionsForCompanyUser` | Account options and default IDs for the five accounting fields (see Accounting accounts). Needs `PM:view`. |
| `GET /options` | `PartyLookupService.findOptionsForCompanyUser` | Active parties for transaction pickers. Query `PartyOptionsQueryDto`: `partyType` or `partyTypes` (comma list; `ALL` means no filter), `match` (`any` default or `all`), `detail=complete` or `includeDetails=true` for the full record, and `search`. An unknown type returns 400 `Choose a valid party type.` Needs **company access only**. |
| `GET /options/:partyType` | Same | Same, with the type taken from the path. |
| `GET /:id` | `PartiesService.findOne` | `{ party, permissions }`. Returns 404 `Party record not found.` outside the company, for deleted parties, and for parties pending user verification. Needs `PM:view`. |
| `POST /` | `PartiesService.create` | `CreatePartyDto`. Returns `{ message: 'Party created successfully.', party }`. Needs `PM:create`. |
| `POST /import` | `PartiesService.importParties` | `{ branchUnitId?, parties: ImportPartyRowDto[] }` (at least 1). Import rows accept ATC descriptions for catalog matching. All rows are saved in one transaction, or none. Returns `N party record(s) imported successfully.` Needs `PM:create`. |
| `PATCH /:id` | `PartiesService.update` | `UpdatePartyDto` (every field optional). Returns `Party updated successfully.` Needs `PM:update`. There is no separate status route; the screens change status by sending the whole record through this route. |

There is no delete route.

`EmployeePartyLookupService.findActiveEmployeeParty(companyId, userId)` (`lookups/employee-party-lookup.service.ts`) is an internal lookup for Core. It returns the active, verified party linked to a user.

## Lifecycle and rules

### Code numbering

- Party codes come from Transaction Number Setup for module `PM` and the request branch. The branch is `branchUnitId`, or else the first active company unit.
- If the sequence is in **manual** mode, `partyCodeNo` is required (`Party code is required.`).
- Otherwise the code is generated inside the create transaction by `resolveTransactionNumberForCompanyBranch`. It skips codes already used, compared without regard to case.
- Codes are unique per company. A duplicate returns 409 `A party with this code already exists.`, either from the pre-check or from the database key.

### Validation on create, update and import (`normalizeCreateDto`, `validateParty`)

- **Party types:** at least one (`Select at least one party type.`). Duplicates are removed.
- **Names:**
  - A non-individual needs a `partyName` (`Party name is required.`) and an active, non-individual entity type (`Select a party entity type.`). An unknown name returns `Choose a valid party entity type.`; a wrong classification returns `Choose a non-individual party entity type.`
  - An individual needs `firstName` and `lastName`.
  - Name fields that do not apply to the classification are saved as null.
- **Types by classification:** Employee and Member are allowed only for individuals (`Employee and Member are only available for individual parties.`).
- **Unique name:** the display name must be unique within the company among parties that are not deleted, ignoring case and extra spaces (409 `A party with this name already exists.`).
  - The display name is `partyName` for a non-individual, and first, middle, last and suffix names joined with spaces for an individual.
  - Import also rejects duplicate codes (manual mode) and duplicate names inside the upload.
- **Fields kept only for the types that use them:**

  | Field | Kept only for |
  |---|---|
  | Receivable and customer-advance accounts; sales tax defaults | Customer |
  | Payable and vendor-advance accounts; purchase tax defaults; `purchaseType` | Vendor |
  | Employee payable type; `cashAdvanceLimit` | Employee |
  | `gender`, `civilStatus`, `nationality` | Employee or Member |
  | `memberRegistrationDate` | Member |
  | FWT and WVAT defaults | Parties whose entity type is a government type |

  Everything else is saved as null.
- **Defaults filled in by the server:**
  - `nationality` becomes `Filipino` for an Employee or Member that sends none.
  - `memberRegistrationDate` becomes today for a Member that sends none.
  - `defaultTaxTreatment` becomes `Inclusive` for a Vendor and `None` otherwise.
  - Import saves each party with its `status` (decision 2026-12-14: client records brought from another system keep their status); blank means `ACTIVE`. The import template has a Status column.
- **Employee:** a Default Employee Payable Account is required (`Default Employee Payable Account is required.`). Its value is an **active Disbursement Type** whose expense account is an active posting account of the company (`Select an active Disbursement Type from this company.`).
- **Accounting accounts:** each one sent must be an active posting account of the company (`Select active posting accounts from this company.`). Nothing else is checked on the server; see Known gaps.
- **Tax defaults:** each source key must name a tax with the right transaction type and tax type (`Select a valid <label> tax.`).
  - Purchase VAT Withholding also needs an official ATC code starting with `WV`.
  - Before DTO validation, blank or `NULL` TIN and mobile values become null. Zero-only TINs and values with fewer than seven digits also become null. TIN digits are formatted to the existing 9, 12 or 14 digit `TinPattern` (`src/common/constants/tin.constant.ts`). An explicitly separated branch code of one to four digits that fits in three digits is padded to three digits (for example `008-154-412-0` and `008-154-412-0000` become `008-154-412-000`). Existing five-digit branch codes remain supported. Philippine mobile values in local or international notation are formatted as `+63 000 000 0000`. Malformed values remain invalid.
  - For imports, `atcCode` is resolved against active tax maintenance records using the official code, alias or a unique description match. Unmatched or ambiguous values are saved as null. Create and update retain the existing free-text contract.
- **Linked records:**
  - `termId` must be a company term whose date mode is not `HOUR` (`Selected term does not exist.`).
  - The responsibility center and payment type must belong to the company.
  - The bank account must belong to the active company.
  - The status of these linked records is **not** checked.
- **Contact:** `email` must be a valid email. `contactNo` must match `+63 000 000 0000`.
- **Addresses:** every address is optional.
  - A blank `addressName` becomes `Address`.
  - Import resolves address names to Philippine Standard Geographic Code (PSGC) names and codes through `AddressService.resolveNames` (`src/core/address/address.service.ts`). This runs for non-foreign rows that name a province, city and barangay. An unknown combination returns 400 `Address not found: …`.
  - On update, sending `addresses` replaces the whole list. Omitting it keeps the stored list.

### The company party

- `syncCompanyParty` (`seed/company-party.seed.ts`) keeps one party per company, with `isCompanyParty = true`. It is called by Books company provisioning (`books-company-provisioning.service.ts`) when a company is created and when its profile is saved again.
- It is created as a Vendor and Customer, with the classification, names, TIN, email and contact taken from the company profile.
- `PATCH /:id` refuses to change its classification or entity type (`Change the company party entity type in Workspace Company settings.`).

### User-linked employee parties

- `ensureUserParty` (`seed/user-party.seed.ts`) and Books company provisioning (`src/books/company-provisioning/books-company-provisioning.service.ts`) create an Employee party for a Core user.
- They use the default Employee payable Disbursement Type. Without one they return `Configure the default Employee payable account before creating an Employee party.`
- A party created for an invited user who is not yet verified is `INACTIVE` with `pendingUserVerification = true`. Every list, option, detail and statistic hides it.
- When the user verifies, Core auth calls `activateWorkspaceUserParties`, which activates the party. When the workspace user is removed, `deletePendingWorkspaceUserParties` deletes it (`src/core/workspace/users/workspace-users.service.ts`).

### Options and cash advance values

Each option carries `cashAdvanceLimit`, `totalCashAdvance` and `availableCashAdvance` / `cashAdvanceBalance`. The total sums the approved amount (or the requested amount) of the party's Cash Advances in `FOR_APPROVAL` or `POSTED`. The available amount is the limit minus the total, never below zero. These values are a rough figure only (see Known gaps): screens that show an employee's Cash Advance balance read `GET cash-advance/employee-balances` instead. Complete options add the full record, the addresses, and account summaries for the five accounting fields.

## Accounting accounts (`utils/party-accounting-account.util.ts`)

| Field | Default account (tag, or the code in `StandardDefaultAccountMappings`) | Options |
|---|---|---|
| `defaultReceivableAccount` | `DEFAULT_RECEIVABLE_ACCOUNT` | Posting descendants of `ACCOUNTS_RECEIVABLE_GROUP` |
| `customerAdvanceAccount` | `CUSTOMER_ADVANCE_ACCOUNT` | Posting descendants of `OTHER_CURRENT_LIABILITIES_GROUP` |
| `defaultPayableAccount` | `DEFAULT_PAYABLE_ACCOUNT` | Posting descendants of `ACCOUNTS_PAYABLE_GROUP` |
| `vendorAdvanceAccount` | `VENDOR_ADVANCE_ACCOUNT` | Posting descendants of `ACCOUNTS_RECEIVABLE_GROUP` |
| `employeePayableAccount` | The Disbursement Type named by `EmployeeReimbursementPayableDisbursementTypeName`, or else the type whose expense account is the mapped employee payable account | Active Expense Disbursement Types with an active posting expense account. The option ID is the **Disbursement Type** ID. |

A group or default account is found by its `accountGroup` tag first, then by the fixed account code in `StandardDefaultAccountMappings` for module `PM`.

## Permissions and access

- List, detail and accounting options need `PM:view`. Create and import need `PM:create`. Update and status changes need `PM:update`. Admin and Super Admin pass through the reserved-role bypass.
- `GET /options` and `GET /options/:partyType` need company access only, because every transaction form uses them.
- The list and detail responses return `permissions` (`getModulePermissions` with import, cancel and uncancel). `canImport` equals `canCreate`.
- There is no branch scope. Parties belong to the whole company.

## Frontend notes

- Pages:
  - list: `ui/parties/PartiesListPage.tsx`, with header, statistic cards and table under `overview/`;
  - form: `ui/parties/PartiesFormPage.tsx`, with tabs for Basic, Contact, Accounting, Tax and Bank;
  - drawer: `ui/parties/dialogs/PartiesDrawer.tsx`, used for quick add from other modules;
  - import: `ui/parties/dialogs/PartiesImportDialog.tsx`.
- Validation (`validations/parties/PartiesValidation.ts`) mirrors the server rules. It adds rules the server does not have:
  - Members need gender, civil status, nationality and a registration date. The server fills in nationality and date instead.
  - At most one address per address type (`Add only one address per address type.`).
  - The ATC code must come from the BIR list.
- **Fixed (2026-12-10).** Buttons follow the `permissions` from the list response:
  - Add Party needs `canCreate` and Import needs `canImport` (`overview/PartyInformationHeader.tsx`).
  - Row Edit and status buttons need `canUpdate` (`overview/table/PartyInformationRecordActions.tsx`).
  - On the form, the view-mode Edit link and the status button need `canUpdate` (`hooks/parties/usePartiesAction.ts`, `PartiesFormPage.tsx`).
  - Opening `/add` or `/edit/:id` by URL is not blocked in the UI; the server returns 403 on save.
- The list changes status from the row actions (`PartyInformationRecordActions.tsx`), after an `AppDialog` confirmation. It sends the whole record through `PATCH /:id`.
- Quick-add buttons inside the form are gated by the owning module's create permission:
  - Add Account Title: COA;
  - Add Disbursement Type: DTM;
  - Add Term: TM;
  - Add Bank: BM.

## Regression checks and verification limits

| Spec | What it asserts |
|---|---|
| `parties.service.spec.ts` | Detail stays inside the active company; responsibility center and payment type must belong to the company; an Employee party needs only the payable default; on update a field sent as `null` is cleared and an omitted field keeps its value |
| `lookups/party-lookup.service.spec.ts` | Basic option filtering; cash advance totals and available amounts; label order for non-individuals; empty values without a limit; complete options; an unsupported type is rejected |
| `mappers/parties.mapper.spec.ts` | Response mapping, the system audit label, the employee payable type ID kept separate from its account summary, and address mapping |
| `utils/party-accounting-account.util.spec.ts` | Employee payable defaults and options come from Disbursement Types; custom payable type through the company mapping |
| `seed/company-party.seed.spec.ts`, `seed/domain-seed-boundary.spec.ts` | The company party is created and updated; user-party provisioning reuses numbering and needs a Core profile and defaults |
| `utils/party-purchase-type.util.spec.ts` | Purchase types are normalized, including legacy comma strings |

These are **not covered** by tests: name uniqueness, import, address resolution, list filters and sorting, and permissions.

## Known gaps and open items

- **Fixed (2026-12-10).** A field cleared in the edit form was not cleared. The frontend sends `null` for an empty optional field, and `mergePartyDto` used `dto.x ?? current.x`, which kept the stored value. Now every nullable field follows one rule (`keepUnlessSent`): an omitted field keeps the stored value and `null` clears it. Fields that cannot be empty (code, classification, party types, status, addresses, tax treatment) still keep the stored value when omitted.
- **Fixed (2026-12-10).** The Parties screens ignored the `permissions` the API returns, so users without rights saw Add Party, Import, Edit and the status buttons and got 403. See Frontend notes.
- **Fixed (2026-12-10).** The Cash Advance Quick Entry "Limit / Balance" column showed the option fields `cashAdvanceLimit` / `cashAdvanceBalance`. It now reads `GET cash-advance/employee-balances` (`CashAdvanceLimitService`), the same source as the main Cash Advance form's limit summary and the submit check.
- **Current Implementation.** The option fields `totalCashAdvance` / `availableCashAdvance` / `cashAdvanceBalance` are still returned and still differ from `cash-advance-limit.service.ts`: they never reduce a `POSTED` advance for liquidation or refunds, ignore the exchange rate, and ignore the company default limit. No screen displays them now. The Cash Advance form still copies `availableCashAdvance` into its `cashAdvanceBalance` form value, which is not shown or sent for limit checks. Removing these fields needs an API change and an Orval regeneration.
- **Documentation Mismatch (fixed here).** The previous doc said supplied accounting accounts must be posting descendants of the expected parent accounts. The server checks only that each account is an active posting account of the company. The descendant rule applies to the dropdown options only. Whether the server should enforce it needs a decision.
- **Current Implementation.** Name uniqueness loads every party of the company into memory on each create, update and import row. It compares individual and non-individual display names with each other. It counts parties pending user verification, which are hidden everywhere else.
- **Current Implementation.** Name uniqueness has no database key, so two concurrent saves with the same name can both succeed. The code is protected by `parties_company_code_key`.
- **Current Implementation.** Linked term, responsibility center, payment type and bank account are checked for company only. Inactive records are accepted.
- **Current Implementation.** The server does not limit addresses to one per type and does not require exactly one default address. Only the frontend checks the per-type rule.
- **Current Implementation.** List sorting by `partyTypes` or `address` falls back to name order.
- **Current Implementation.** Each status change re-sends and re-validates the whole record. A party whose saved data no longer passes validation cannot change status until it is fixed. One example is an Employee whose payable Disbursement Type was deactivated.
- **Current Implementation.** The accounting group and default lookups fall back to fixed account codes from `StandardDefaultAccountMappings` when no account has the tag. This is the same moved-account risk recorded for Chart of Accounts.
