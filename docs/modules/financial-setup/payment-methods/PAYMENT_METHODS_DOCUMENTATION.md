# Payment Methods Backend Documentation

Payment Methods (`PT`, Prisma model `PaymentType`) is the list of ways money is paid or received, for example *Cash*, *Check*, *InstaPay* or *E-Wallet*. Each method has one classification (`CASH`, `BANK_TRANSFER`, `CHECK`, `DIGITAL_WALLET`, `DEBIT_MEMO`), and transaction forms use the classification to decide what to ask for (bank, check number, release flow). The controller, services, DTOs, seed and the default-cash helper live in `src/books/financial-setup/payment-methods/`. The database layer keeps the old names (`PaymentType`, `paymentTypeId`) after the 2026-12-09 terminology rename.

## Persistence and API

The Books Prisma schema at `prisma/books/models/maintenance.prisma` defines the following record.

| Record | Storage and constraints |
| --- | --- |
| `PaymentType` (`payment_types`) | One row per method per company. `companyId` and `name` are unique together (`payment_types_company_name_key`). Stores `name` (150), `description` (500, stored as empty string when blank), `classification` (`PaymentTypeClassification`), `sortOrder` (default 0), `status` (`ACTIVE`/`INACTIVE`), user audit IDs, timestamps and `deletedAt`. Indexed by company, sort order, status and classification. |
| Consumers | Party default payment type, Cash Advance Type `defaultPaymentTypeId` (`onDelete: SetNull`), and the payment method fields of CA, CV, DV, receipts and other transactions. |

JWT-protected version 1 API under `/financial-setup/payment-methods` (`payment-methods.controller.ts`).

| Endpoint | Contract and owner |
| --- | --- |
| `GET /` | Paginated list (`PaymentMethodsService.findAll`). Query: `search` (name or description), `classification`, `status`, `page`, `limit`, `sortBy` (default `sortOrder`), `sortDirection`. Returns `{ paymentTypes, statistics, pagination, permissions }`. Statistics count totals by status and by each classification. Needs `PT:view`. |
| `GET /options` | Active, non-deleted methods for pickers (`PaymentTypeLookupService.findOptionsForCompanyUser`), optional `search` (name) and `classification`. Ordered by sort order, name, ID. Company access only. |
| `GET /options/:type` | Same, filtered by classification from the path. `:type` is upper-cased with hyphens turned into underscores, so `cash`, `bank-transfer`, `check`, `digital-wallet` and `debit-memo` all work. Anything else returns 400 `Payment Type option type must be bank-transfer, check, digital-wallet, or debit-memo.` |
| `GET /:id` | One method with `permissions`. Needs `PT:view`. 404 `Payment type not found.` |
| `POST /` | Create (`CreatePaymentTypeDto`: `name`, `description`, `classification`, `sortOrder`, `status`). Needs `PT:create`. |
| `POST /import` | `{ paymentTypes: CreatePaymentTypeDto[] }`, inserted together with `createMany` in one transaction. Needs `PT:create`. |
| `PATCH /:id` | Partial update, status included. Needs `PT:update`. |

There is no separate status endpoint and no delete endpoint. Status changes go through `PATCH /:id`.

## Business rules

- **Name.** Required after trim (`Payment type name is required.`). Unique per company, case-insensitive, among non-deleted rows (409 `A payment type with this name already exists.`). The database key also stops races.
- **Sort order.** When omitted on create, the next value is the highest sort order of the company plus 10. Imported rows without a sort order get 0, so they sort before existing methods.
- **Import.** Rejects duplicate names within the upload, ignoring case and extra spaces (`Duplicate payment type in upload: …`), and names that already exist (`Payment type already exists: …`). All rows are saved or none.
- **Classification can change** on update. Transactions that already used the method keep what they saved, but new transactions follow the new classification.
- **Default Cash method.** `utils/default-cash-payment-type.util.ts` `findDefaultCashPaymentType` returns the company's active `CASH` method with the lowest sort order. There is no hard-coded "Cash" name (decision 2026-11-26). Cash Advance Types report a Cash default with this method's ID and name, and Cash Advance routes a Cash release to a Cash Voucher. If a company inactivates or reclassifies every `CASH` method, this lookup returns null.
- **Seeding.** `seed/payment-methods.seed.ts` creates Cash (`CASH`), Internal Bank Transfer, Intercompany Bank Transfer, InstaPay, PESONet (`BANK_TRANSFER`), Check, Manager's Check (`CHECK`), E-Wallet (`DIGITAL_WALLET`) and Debit Memo (`DEBIT_MEMO`), skipping names that exist.

## Permissions and access

- `PT:view` for the list and detail; `PT:create` for create and import; `PT:update` for update and status. Admin and Super Admin pass through the reserved-role bypass. Responses include `permissions` with `includeImport`.
- `/options` and `/options/:type` need only company access.
- Methods are company-wide; there is no branch scope.

## Regression checks and verification limits

| Spec | Covers |
| --- | --- |
| `payment-methods.service.spec.ts` | Active methods for a requested classification. |
| `lookups/payment-type-lookup.service.spec.ts` | Active-only filter and string IDs. |

These are mocked unit tests. Create, update, import validation, sort-order assignment and the default Cash lookup have no direct test.

## Known gaps and open items

- **Current Implementation.** `/options/:type` accepts `cash`, but its error message does not list it.
- **Current Implementation.** `PaymentMethodsService.findOptions` duplicates the lookup service and no route calls it.
- **Suspected Bug.** Inactivating or reclassifying a method does not check Parties, Cash Advance Types or open transactions that use it. Inactivating the last `CASH` method removes the Cash default that Cash Advance Types report.
- **Documentation Mismatch (fixed here).** The previous doc said sort order is maintained server-side for every save. It is computed only when a single create omits it; imports default to 0.
