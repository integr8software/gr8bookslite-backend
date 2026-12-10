# Cash Advance Types Backend Documentation

Cash Advance Types (`CATM`) is the company-wide catalog of Cash Advance purposes, for example *Business Travel* or *Emergency Needs*. Each type owns the Advance Account (Employee Advance) that a Cash Advance posts to. A type can also set a spending limit, a liquidation term, a due-date basis, and a default disbursement method, which Cash Advance (`CA`) snapshots on each request. The controller, service, DTOs, account helper and seed live in `src/books/financial-setup/cash-advance-types/`. How Cash Advance uses these values is in `docs/modules/cash-disbursements/cash-advance/CASH_ADVANCE_DOCUMENTATION.md`.

## Persistence and API

The Books Prisma schema at `prisma/books/models/maintenance.prisma` defines the following record.

| Record | Storage and constraints |
| --- | --- |
| `CashAdvanceType` (`cash_advance_types`) | One row per type per company. `companyId` + `name` and `companyId` + `code` are each unique. Stores `code` (120, immutable once issued), `name` (150), `description` (500), `liquidationTermId` (`Term`, `onDelete: SetNull`), `limit` (Decimal 18,2; null means no type limit), `dueDateBasis` (`CASH_RELEASE`, `ACTUAL_ARRIVAL` or null), `defaultPaymentTypeId` (`PaymentType`, `onDelete: SetNull`), `defaultDisbursementMethod` (`CASH` or null), `advanceAccountId` (`ChartAccount`, `onDelete: Restrict`), `status` (`ACTIVE`/`INACTIVE`, stored as text), user audit IDs and timestamps. |
| `CashAdvance.cashAdvanceTypeId` | Every Cash Advance save, drafts included, needs an active type (Cash Advance doc, "Required type"). The request snapshots the type's account, term period and date mode, due basis and disbursement defaults. |

JWT-protected version 1 API under `/financial-setup/cash-advance-types` (`cash-advance-types.controller.ts`).

| Endpoint | Contract and owner |
| --- | --- |
| `GET /advance-accounts` | Every active, non-deleted posting chart account of the company: `{ options: [{ accountId, accountCode, accountTitle }] }`. Needs `CATM:view` or `CA:view`. |
| `GET /` | Every type of the company, ordered by code: `{ records }`. Each record adds `advanceAccountCode`, `advanceAccountTitle`, `liquidationTermName`, `term` (period), `termUnit` (date mode), `limit` as a number, `defaultPaymentTypeName`, `createdBy` (`System Generated` for seeded rows) and `updatedBy`. Needs `CATM:view` or `CA:view`. |
| `POST /` | Create (`SaveCashAdvanceTypeDto`). Needs `CATM:create`. Returns `{ record }`. |
| `PUT /:id` | Update with the same DTO. Needs `CATM:update`. |
| `PUT /:id/status` | `{ status: 'ACTIVE' \| 'INACTIVE' }`. Needs `CATM:update`. |

There is no detail route, no delete route and no backend import route.

## Code numbering

New codes use the Transaction Number Setup sequence for `CATM` (`resolveTransactionNumberForCompanyBranch`). The default is automatic: `CATM` plus six digits, starting at 1. Administrators can change the format or switch to manual input; in manual mode the client sends `code`. Types belong to the company, not a branch, so the sequence must cover all branches. The service reads the sequence through the first active company branch and fails with `Set up an active company branch before adding Cash Advance Types.` when there is none. Already issued codes (case-insensitive) are skipped. Updates never change a code. Existing records were given codes in creation order by migration.

## Advance Account ownership (decision 2026-11-23)

A Cash Advance Type maps directly to its Account Title and Code. It no longer references a Disbursement Type.

- `advanceAccountId` must be an active, non-deleted posting account of the same company. Any account category is eligible. `resolveCashAdvanceTypeAccount` (`cash-advance-type-account.ts`) enforces this and has no employee or Party fallback.
- The account is checked on create, on any save that sends an account, on any save of an active type, and on activation. Error: `Configure an active Advance Account on the Cash Advance Type, linked to an active posting account in this company.` An inactive type can be saved without an account.
- Omitting `advanceAccountId` keeps the stored value; `null` clears it.
- A type with no valid account blocks every new Cash Advance save, drafts included. Several types may share one account; each request records its own employee, so balances stay separate.
- Migration `20261123150000_cash_advance_type_direct_account` copied each type's former Disbursement Type expense account into `advance_account_id` and dropped `advance_disbursement_type_id`. New Cash Advances leave `disbursementTypeId` and `disbursementTypeSnapshot` null; older ones keep their saved type for history. The SQL-only development reset and backfill are in `docs/deployment/database/cash-advance-type-account-cutover.md`.
- Parties no longer has an employee advance account. Employee Payable stays a separate reimbursement default.

## Business rules

- **Name.** Required after trim (`Enter a Cash Advance Type name.`). Unique per company, case-insensitive (400 `A Cash Advance Type with this name already exists.`).
- **Limit.** Optional, at least 0, up to 2 decimals. Null means the type has no limit; zero is a real limit. The company `defaultLimit` never applies to types. Utilization is per employee and type (Cash Advance doc, "Two independent running limits").
- **Liquidation term.** Optional; must be an active, non-deleted company `Term` (`Select an active Liquidation Term from this company.`). Hour terms (`TermDateMode.HOUR`) are allowed here and only here. A type without a term uses Module Settings `defaultLiquidationHours` (default 48). Later term edits do not change existing Cash Advance due dates, because each request snapshots the term.
- **Due basis.** `CASH_RELEASE` (labelled Fund Release) or `ACTUAL_ARRIVAL` (Travel Arrival); null inherits Module Settings `defaultDueDateBasis`. Omitting the field keeps the stored value.
- **Default disbursement method.** Either `defaultPaymentTypeId` (an active company Payment Type, `Select an active Default Disbursement Method from this company.`) or `defaultDisbursementMethod = 'CASH'`, never both (`Select either Cash or a Payment Type as the Default Disbursement Method, not both.`). Saving CASH clears the Payment Type; saving a Payment Type or an explicit null method clears CASH; omitting both keeps the stored values. A CASH default is reported with the company's Cash Payment Type ID and name (classification `CASH`, active, lowest sort order; null when the company has none). The CA form prefills Payment Method from the type first, then from the employee's default.
- **Status.** Inactive types cannot be selected on new Cash Advances. Inactivating does not check open requests.
- **Seeding.** Company provisioning (`src/books/company-provisioning/books-company-provisioning.service.ts`) and the maintenance seed add 14 standard types in this order: Business Travel, Local Transportation, Meals & Representation, Office Supplies, General Operations, Project Activities, Site Operations, Material Procurement, Emergency Needs, Training & Seminars, Government Fees & Permits, Client Activities, Employee Activities, Miscellaneous. Existing names (case-insensitive) and issued codes are skipped, and existing types are never changed. Seeded types are active, with limit, term, due basis and payment method unset. Their Advance Account is the expense account of the company's single active `Advances To Employees` Disbursement Type, when exactly one exists and its account is an active posting Asset account; otherwise it is null. Provisioning seeds the Chart of Accounts and Disbursement Types first.

## Permissions and access

- Reads (`GET /`, `GET /advance-accounts`) accept `CATM:view` or `CA:view`, so Cash Advance users can pick a type without maintenance access.
- Create (Add, Import, and the Cash Advance form's Add Cash Advance Type) needs `CATM:create`; update and status need `CATM:update` (user decision 2026-12-10, the same rule as other Financial Setup modules). Admin and Super Admin pass through the reserved-role bypass.
- Types are company-wide; there is no branch scope.

## Neo AI

Neo AI registers `CATM` under Financial Setup with the standard explain and open tools. Cash Advance Type aliases resolve to `CATM`, separately from Cash Advance (`CA`). Covered by `src/books/ai-assistant/catalog/ai-module-profile.registry.spec.ts`.

## Frontend notes

- The maintenance drawer and reviewed imports require an explicit Advance Account. Imports match the account by title, code or ID.
- The quick-add "Add Account Title" for the Advance Account (`useCashAdvanceTypeAdvanceAccount`) needs `COA:create` (decision 2026-12-09).

## Regression checks and verification limits

| Spec | Covers |
| --- | --- |
| `cash-advance-type-account.spec.ts` | An account is required and no employee fallback is searched; an unavailable account is rejected. |
| `cash-advance-types.service.spec.ts` | Advance account options use the same constraints as saves; unavailable accounts rejected on save and activation; CA or CATM view for lookups; company-wide create with a decimal limit; manual code forwarded and codes immutable; CA users read but need CATM to change; duplicate names and unknown terms; hour term, due basis and payment method; unknown payment method and older clients keeping defaults; Cash default and Cash Payment Type; Cash versus Payment Type exclusivity and clearing; status only in the active company. |
| `seed/cash-advance-type.seed.spec.ts` | Missing names added in order; existing names untouched on repeat seeding. |

These are mocked unit tests.

## Known gaps and open items

- **Fixed 2026-12-10.** The seed used to create types as `ACTIVE` with a null `advanceAccountId` when it found no single valid `Advances To Employees` account. It now creates them `INACTIVE` in that case, matching save and activation, which both require an account. Rows already seeded that way are not repaired. Covered by `seed/cash-advance-type.seed.spec.ts`.
- **Fixed 2026-12-10.** Create used to need `CATM:update`. It now needs `CATM:create` (`You do not have permission to add Cash Advance Types.`); `useCashAdvanceMaintenanceAccess` exposes `canCreate` for Add and Import. Covered by `cash-advance-types.service.spec.ts`.
- **Current Implementation.** A duplicate name returns 400, not 409 as in other Financial Setup modules. The name check and insert are not in one transaction; the database key stops a concurrent duplicate. Since 2026-12-10 that unique-key error returns 409 `A Cash Advance Type with this name or code already exists.` (it used to be HTTP 500 through `GlobalExceptionFilter`).
