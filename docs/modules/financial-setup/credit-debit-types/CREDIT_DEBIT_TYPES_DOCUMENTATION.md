# Credit & Debit Types Backend Documentation

Credit & Debit Types (`CDM`) is the list of memo types a company uses on Credit Memos and Debit Memos, for example *Sales Return*, *Price Adjustment* or *Bank Charge*. Each record has a memo category (Credit or Debit), a name, a purpose and a default account from the Chart of Accounts. The controller, service, DTOs and seed live in `src/books/financial-setup/credit-debit-types/`.

## Persistence and API

The Books Prisma schema at `prisma/books/models/maintenance.prisma` defines the following record.

| Record | Storage and constraints |
| --- | --- |
| `CreditDebitType` (`credit_debit_types`) | One row per memo type. Stores `memoKind` (`CREDIT`/`DEBIT`), `name` (250), `description` (500, the purpose), `status` (`ACTIVE`/`INACTIVE`, `ChartAccountStatus`), `defaultCoaId` (Chart of Accounts FK, `onDelete: Restrict`), user audit IDs and timestamps. `companyId`, `memoKind` and `name` are unique together (`credit_debit_types_company_kind_name_key`), so the same name can exist once as Credit and once as Debit. Indexed by company and status, and by `defaultCoaId`. Credit and Debit Memos reference the type by `credit_debit_type_id`. Migration `20261214170000_drop_redundant_type_columns` (2026-12-14) dropped `seed_key` and `normalized_name`. |

JWT-protected version 1 API under `/financial-setup/credit-debit-types` (`credit-debit-types.controller.ts`).

| Endpoint | Contract and owner |
| --- | --- |
| `GET /` | Every record of the active company, ordered by kind and ID; no paging, search or filter. Returns `{ records: [{ id, memoKind, name, description, defaultCoaId, defaultCoaCode, defaultCoaTitle, status }], permissions }`. Needs `CDM:view`. |
| `GET /options` | Active memo types of the active company, ordered by kind and ID: `{ records }`, same record shape as the list, no `permissions`. Needs company access only. Used by the Credit Memo and Debit Memo forms. |
| `GET /:id` | `{ record }`. Needs `CDM:view`. 404 `Memo type not found.` outside the company. |
| `POST /` | Create (`SaveCreditDebitTypesDto`). Needs `CDM:create`. Returns `{ record }`. |
| `PATCH /:id` | Full replace with the same DTO (every field required). Needs `CDM:update`. |
| `PATCH /:id/status` | `{ status }`, changes only status and `updatedByUserId`. Needs `CDM:update`. |

There is no delete endpoint.

## Validation and business rules

- **DTO.** `memoKind` must be `CREDIT` or `DEBIT`; `status` must be `ACTIVE` or `INACTIVE`. `name` (max 250) and `description` (max 500) are trimmed and required. `defaultCoaId` is required.
- **Uniqueness.** The name is unique per company and memo category, ignoring case. The service checks it with a case-insensitive query before saving (409 `This memo type already exists for the selected Memo Category.`); the case-sensitive database key catches races with the same message.
- **Default account.** `defaultCoaId` must be an active posting account of the company (`Select an active posting account from the Chart of Accounts as the Default Account.`). A type cannot be activated without one.
- **Kind can change.** Update may change `memoKind`; the uniqueness check then applies to the new category.
- **Status.** Inactive records stay in `GET /` and are left out of `GET /options`.
- **Seeding.** `seed/credit-debit-types.seed.ts` `seedCompanyCreditDebitTypesDefaults` inserts the 8 Credit and 12 Debit defaults that the company does not have yet, matched by category and name ignoring case (`creditDebitTypeNameKey`). It never overwrites a record. A default without its standard account is created `INACTIVE`. It runs during company provisioning and in the `credit-debit-types` company bootstrap step (`prisma/company-bootstrap/company-bootstrap.registry.ts`). Accepted trade-off (2026-12-14): a default the company renamed is created again by a bootstrap repair.
- **Default accounts revised (decision 2026-12-17).** Credit Price Adjustment and Other Customer Credit post to Sales Allowances (`4010000005`); Overbilling Adjustment and Short Shipment to VAT Sales (`4010000001`, the original revenue account). Debit Freight / Delivery, Handling, Late Payment, Finance / Interest, Bank and Miscellaneous charges post to the new Other Revenues accounts `4040000001`–`4040000006` (Freight and Delivery Income, Handling Fee Income, Penalty Income, Interest Income, Bank Charge Recovery, Miscellaneous Income). The rest are unchanged. Only new companies get these defaults; there is no data migration, so existing companies keep their types' current accounts (the chart bootstrap repair still adds the new accounts).

## Consumers

The Credit Memo and Debit Memo forms call `GET /options`, keep the records of their own category, and send `creditDebitTypeId`. The memo also keeps the type name as text.

## Permissions and access

- `CDM:view` for the list and `GET /:id`; `GET /options` needs company access only; `CDM:create` for create, `CDM:update` for update and status. Admin and Super Admin pass through the reserved-role bypass. The list response includes `permissions` from `getModulePermissions(user, companyId, 'CDM')`.
- `canImport` is derived from `CDM:create`. The frontend uploader uses the existing create endpoint for each record. Header analysis and upload history use `credit-debit-types` through the shared import-history API; history reads require `CDM:view` and recording requires `CDM:create`.
- Records are company-wide; there is no branch scope.

## Frontend notes

Files are in `gr8bookslite-frontend/packages/src/products/books/{ui,hooks,services,validations,data,constants}/financial-setup/credit-debit-types/`. `CreditDebitTypesValidation.ts` mirrors the required fields and lengths. List filtering and search happen in the browser because the API returns every record.

## Regression checks and verification limits

`credit-debit-types.service.spec.ts` covers company-scoped reads with serialized IDs, rejection of writes without create permission before any read, no update outside the company, the case-insensitive duplicate-name check (create, and update excluding the record itself), the conflict message on a database race, status-only updates, and seeding of the 20 defaults that skips an existing type of any letter case. These are mocked unit tests.

## Known gaps and open items

- **Fixed 2026-12-10.** Credit and Debit Memo forms used to call the maintenance list, which needs `CDM:view`; users without it silently got the hard-coded fallback list. The forms now call `GET /options` (company access only). The frontend calls it through the generated `creditDebitTypesControllerFindOptionsV1`.
- **Current Implementation.** The forms still show the hard-coded list when the company has no active memo type of that kind.
- **Documentation Mismatch (fixed here).** The previous doc said integrations should filter by `status: 'Active'`. That is still true, but there is no server-side filter: callers must filter the full list themselves.
