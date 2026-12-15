# Payment Terms Backend Documentation

Payment Terms (`TM`, Prisma model `Term`) defines credit periods, for example *30 Days*, *2 Months* or *48 Hours*, with an optional downpayment. Sales, billing, purchasing and payables use day, month and year terms to compute due dates. Cash Advance Types use terms, including hour terms, as liquidation periods. The controller, services, DTOs, due-date utility and seed live in `src/books/financial-setup/payment-terms/`. The database layer keeps the name `Term` after the 2026-12-09 terminology rename.

## Persistence and API

The Books Prisma schema at `prisma/books/models/maintenance.prisma` defines the following record.

| Record | Storage and constraints |
| --- | --- |
| `Term` (`terms`) | One row per term per company. Stores `name` (150), `termType` (`TermType`: only `CREDIT`), `description` (500, empty string when blank), `dateMode` (`DAY`, `MONTH`, `YEAR`, `HOUR`), `period` (integer), `downpayment` (Decimal 18,2, default 0), `downpaymentType` (`PERCENTAGE` default or `AMOUNT`, stored as text), `status` (`ACTIVE`/`INACTIVE`), user audit IDs, timestamps and `deletedAt`. Indexed by company, status and term type. `companyId` + `name` is unique (`terms_company_name_key`, migration `20261210090000_terms_company_name_unique`). |
| Consumers | Party default term, Cash Advance Type `liquidationTermId` (`onDelete: SetNull`), and the term fields of AP, PO, DR, billing, BI, BS, SI and Service Invoice. |

JWT-protected version 1 API under `/financial-setup/payment-terms` (`payment-terms.controller.ts`).

| Endpoint | Contract and owner |
| --- | --- |
| `GET /` | Paginated list (`PaymentTermsService.findAll`). Query: `search` (name or description), `termType`, `dateMode`, `status`, `page`, `limit`, `sortBy` (default `name`), `sortDirection`. Returns `{ terms, statistics, pagination, permissions }`; statistics count by status, type and the DAY, MONTH and YEAR modes. Needs `TM:view`. |
| `GET /options` | Active, non-deleted terms for pickers (`TermsLookupService.findOptionsForCompanyUser`). Query: `search`, `termType`, `dateMode`, `includeHours` (`'true'`/`'false'`). Hour terms are excluded unless `includeHours=true` or `dateMode=HOUR`. Company access only. |
| `GET /:id` | One term with `permissions`. Needs `TM:view`. 404 `Term definition not found.` |
| `POST /` | Create (`CreateTermDto`). Needs `TM:create`. |
| `POST /import` | `{ terms: CreateTermDto[] }`, created in one transaction. Needs `TM:create`. |
| `PATCH /:id` | Partial update, status included. Needs `TM:update`. |

There is no separate status endpoint and no delete endpoint.

## Business rules

- **Name.** Required after trim (`Term name is required.`). Unique per company, case-insensitive, among non-deleted rows (409 `A term with this name already exists.`).
- **Period.** A whole number. For `CREDIT` terms (the only type) it must be at least 1 (`Credit terms must specify a period of 1 or greater.`), checked against the merged values on update.
- **Downpayment.** Optional, zero or more, up to 2 decimals. With `PERCENTAGE` it cannot exceed 100; with `AMOUNT` it is an exact amount. Unknown stored types map to percentage in responses (`mappers/payment-terms.mapper.ts`).
- **Hour terms (Cash Advance only).** `HOUR` terms count elapsed hours, not business hours. Credit-term consumers exclude them, and the options route hides them unless asked. Migration `20261117090100` seeded an active "48 Hours" term for each company that had terms.
- **Due date.** `terms-due-date.util.ts` `calculateTermDueDate(baseDate, term)` adds the period in UTC calendar days, ignoring the time of day. `MONTH` and `YEAR` keep the day of month and clamp to month end, so 31 Jan + 1 month is 28 or 29 Feb. Example: 17 Nov 2026 + 120 days = 17 Mar 2027. Cash Advance computes hour-based due times itself (Cash Advance doc, "Hour terms").
- **Edits do not reach existing documents.** Cash Advance snapshots the term period and date mode on each request. Other consumers store their own computed due date.
- **Import.** Rejects duplicate names in the upload and names that already exist (`Term already exists: …`). All rows are saved or none.
- **Seeding.** `seed/payment-terms.seed.ts` creates day-based defaults (7, 15, 30, 45, 60, 90, 120 Days and more), skipping names that exist.

## Permissions and access

- `TM:view` for the list and detail; `TM:create` for create and import; `TM:update` for update and status. Admin and Super Admin pass through the reserved-role bypass.
- `GET /options` needs only active company membership, not `TM:view` (`terms-lookup.service.spec.ts`).
- The service uses the guard-verified company and ignores any client-supplied company ID (`terms-persistence-boundary.spec.ts`).
- Terms are company-wide; there is no branch scope.

## Regression checks and verification limits

| Spec | Covers |
| --- | --- |
| `payment-terms.controller.spec.ts` | Options go to the lookup service; the full list stays on the maintenance service. |
| `payment-terms.service.spec.ts` | Active day-based options scoped to the company; `termType` filter and sort. |
| `lookups/terms-lookup.service.spec.ts` | Company members without `TM:view` can read options; inactive membership rejected; `termType` filter. |
| `mappers/payment-terms.mapper.spec.ts` | Exact-amount downpayments, audit names, legacy downpayment types default to percentage. |
| `terms-due-date.util.spec.ts` | Days across year end, month clamping, years, time of day ignored. |
| `terms-persistence-boundary.spec.ts` | Missing Core membership rejected before Books queries; guard-verified company used. |

These are mocked unit tests. Create, update, import and the hour-term exclusion in options have no direct test.

## Known gaps and open items

- **Fixed 2026-12-10 (user decision: a term name is unique within each company).** Migration `20261210090000_terms_company_name_unique` adds `terms_company_name_key`. It first stops with an error if a company already has exact duplicate names. The service still rejects names that differ only by case or spaces. A concurrent create or import that reaches the key returns 409 `A term with this name already exists.` Covered by `payment-terms.service.spec.ts`. Applied to the local database on 2026-12-10; shared, staging and production still need `migrate deploy`.
- **Current Implementation.** `calculateTermDueDate` treats an `HOUR` term as days. This is safe only because credit consumers exclude hour terms.
- **Current Implementation.** List statistics count DAY, MONTH and YEAR terms but not HOUR terms. They also return `cashTerms`, `codTerms` and `advancePaymentTerms`, which are always 0 because `TermType` has only `CREDIT`.
- **Current Implementation.** `PaymentTermsService.findOptions` duplicates the lookup service and does not exclude hour terms; no route calls it.
- **Documentation Mismatch (fixed here).** The previous doc did not mention hour terms, downpayments, the due-date utility, or that options need no `TM:view`.
