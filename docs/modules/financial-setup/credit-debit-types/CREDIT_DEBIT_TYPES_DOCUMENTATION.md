# Credit / Debit Types Backend Documentation

Credit / Debit Types (`CDM`) is the list of reasons a company uses on Credit Memos and Debit Memos, for example *Sales Return*, *Price Adjustment* or *Bank Charge*. Each record has a memo kind (Credit or Debit), a name, a purpose and a suggested default account written as text. It is a reference list only: it does not link to the Chart of Accounts and does not drive posting. The controller, service, DTOs and seed live in `src/books/financial-setup/credit-debit-types/`.

## Persistence and API

The Books Prisma schema at `prisma/books/models/maintenance.prisma` defines the following record.

| Record | Storage and constraints |
| --- | --- |
| `CreditDebitMaintenance` (`credit_debit_maintenance`) | One row per memo type. `companyId`, `memoKind` and `normalizedName` are unique together (`credit_debit_maintenance_company_kind_name_key`), so the same name can exist once as Credit and once as Debit. `companyId` and `seedKey` are unique together (seeded rows only). Stores `memoKind` (`Credit`/`Debit`), `memoType` (150), `normalizedName` (trimmed, lower case), `purpose` (500), `defaultAccount` (250, free text), `status` (`Active`/`Inactive`), user audit IDs and timestamps. Indexed by company and status. |

JWT-protected version 1 API under `/financial-setup/credit-debit-types` (`credit-debit-types.controller.ts`).

| Endpoint | Contract and owner |
| --- | --- |
| `GET /` | Every record of the active company, ordered by kind and ID; no paging, search or filter. Returns `{ records: [{ id, memoKind, memoType, purpose, defaultAccount, status }], permissions }`. Needs `CDM:view`. |
| `GET /options` | Active memo types of the active company, ordered by kind and ID: `{ records }`, same record shape as the list, no `permissions`. Needs company access only. Used by the Credit Memo and Debit Memo forms (`fetchCreditDebitTypeOptions`). |
| `GET /:id` | `{ record }`. Needs `CDM:view`. 404 `Memo type not found.` outside the company. |
| `POST /` | Create (`SaveCreditDebitTypesDto`). Needs `CDM:create`. Returns `{ record }`. |
| `PATCH /:id` | Full replace with the same DTO (every field required). Needs `CDM:update`. |
| `PATCH /:id/status` | `{ status }`, changes only status and `updatedByUserId`. Needs `CDM:update`. |

There is no delete endpoint.

## Validation and business rules

- **DTO.** `memoKind` must be `Credit` or `Debit`; `status` must be `Active` or `Inactive`. `memoType` (max 150), `purpose` (max 500) and `defaultAccount` (max 250) are trimmed and required.
- **Uniqueness.** The name is unique per company and kind after trim and lower-casing. A duplicate on create or update returns 409 `This memo type already exists for the selected Credit / Debit category.`
- **Default account is text.** `defaultAccount` holds an account title or a list of suggested accounts for the user to read. It is not validated against the Chart of Accounts.
- **Kind can change.** Update may change `memoKind`; the uniqueness check then applies to the new kind.
- **Status.** Inactive records stay in `GET /`; consumers filter them.
- **Seeding.** `seed/credit-debit-types.seed.ts` `seedCompanyCreditDebitTypesDefaults` inserts 8 Credit and 12 Debit defaults with stable `seedKey` values, using `createMany` with `skipDuplicates`. It never overwrites a record the company has changed. It runs during company provisioning (`src/books/company-provisioning/books-company-provisioning.service.ts`).

## Consumers

The Credit Memo and Debit Memo form pages (`gr8bookslite-frontend/packages/src/products/books/hooks/general-journal/credit-memo/useCreditMemoFormPage.ts`, `.../debit-memo/useDebitMemoFormPage.ts`) call `GET /`. Each page keeps the active records of its own kind and shows the name and purpose. The chosen name is saved on the memo as text, so renaming or inactivating a type does not change existing memos. When no record of that kind comes back, the pages fall back to a hard-coded list of the default names.

## Permissions and access

- `CDM:view` for the list and `GET /:id`; `GET /options` needs company access only; `CDM:create` for create, `CDM:update` for update and status. Admin and Super Admin pass through the reserved-role bypass. The list response includes `permissions` from `getModulePermissions(user, companyId, 'CDM')`.
- Records are company-wide; there is no branch scope.

## Frontend notes

Files are in `gr8bookslite-frontend/packages/src/products/books/{ui,hooks,services,validations,data,constants}/financial-setup/credit-debit-types/`. `CreditDebitTypesValidation.ts` mirrors the required fields and lengths. List filtering and search happen in the browser because the API returns every record.

## Regression checks and verification limits

`credit-debit-types.service.spec.ts` covers company-scoped reads with serialized IDs, rejection of writes without create permission before any read, no update outside the company, duplicate-name normalization with the conflict message, status-only updates, and seeding of all 20 defaults without overwriting records. These are mocked unit tests.

## Known gaps and open items

- **Fixed 2026-12-10.** Credit and Debit Memo forms used to call the maintenance list, which needs `CDM:view`; users without it silently got the hard-coded fallback list. The forms now call `GET /options` (company access only). The frontend calls it through the generated `creditDebitTypesControllerFindOptionsV1`.
- **Current Implementation.** The forms still show the hard-coded list when the company has no active memo type of that kind.
- **Current Implementation.** `defaultAccount` is free text and has no effect on posting. If memo types should drive accounts, that needs a decision and a schema change.
- **Documentation Mismatch (fixed here).** The previous doc said integrations should filter by `status: 'Active'`. That is still true, but there is no server-side filter: callers must filter the full list themselves.
