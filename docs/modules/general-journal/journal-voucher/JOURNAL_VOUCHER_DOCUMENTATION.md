# Journal Voucher Backend Documentation

Journal Voucher (`JV`) stores journal transactions and exposes eligible posted lines to downstream modules. Cash Advance liquidation uses a JV linked to a posted Employee Advance release.

Posted CV/DV releases from a Cash Advance with multiple employee rows are eligible for JV copying. Availability still requires an effective release and positive unliquidated balance. Settlement totals match advance clearing by each CA employee's party code and advance account, then aggregate the posted credits for the linked release. Refund and reimbursement settlement retain their separate single-employee restriction.

## Backend, persistence, and API

The live NestJS module is `src/books/general-journal/journal-voucher/` in the backend. `journal-voucher.service.ts` owns lifecycle, numbering, source linkage, approval-aware status, audit, and journal persistence. `services/journal-voucher-accounting.service.ts` owns balance validation. `services/journal-voucher-lookup.service.ts` supplies branch, tax, party, account, responsibility center, currency, and maintenance options. `copy-from/journal-voucher-copy-source.service.ts` exposes eligible posted JV details to downstream modules.

The JWT-protected controller serves version 1 routes under `/general-journal/journal-voucher`. The frontend client is `JournalVoucherService.ts`.

| Endpoints | Purpose |
| --- | --- |
| `GET /`, `GET /:id` | List with statistics, pagination, and permissions. Detail includes the mapped voucher, source details, and entries. |
| `POST /`, `PATCH /:id`, `PATCH /:id/status` | Save or submit a voucher and change its status. DTOs define header, currency/rate, source details, attachments, and accounting lines. |
| `GET /lookups`, `GET /maintenance-types` | Form lookup and maintenance options used by JV and payment voucher callers. |
| `POST /import/analyze` | Suggest detail import header mappings from headers only. Requires JV create access; local synonyms, abbreviations and minor spelling variants, including `Name` → Party Name, work without an AI key. |
| `GET /payment-voucher-usage`, `GET /copy-from/candidates` | Identify payment-source usage and remaining CA source availability. Provide posted JV sources for APV, CV, DV, OR, and AR. |
| `GET /:id/audit-trail`, `POST /:id/view` | Fetch record audit events and record an open in view/edit mode. |

`prisma/books/models/accounting.prisma` defines `JournalVoucher`, unique by company, branch, and transaction number. It stores draft accounting lines and attachments as JSON. Transaction/source detail rows are stored in JournalVoucherDetail through the details relation, with optional `cvId` or `dvId` references. Effective journal rows live under `JournalEntryHeader` and its details with reference type `JV` and the voucher's numeric ID. Changing a number updates journal reference metadata. The stored branch is immutable after create.

Active company and module permissions gate access. Lists resolve a branch. Source CV/DV lookup requires the same company and branch and a posted, non-deleted voucher. The detail service applies a branch predicate when a branch is provided. Update and status methods load by company and ID, so any requirement for stricter branch-scoped record access needs verification across guards, services, and tests. A UI branch filter alone cannot enforce that policy.

## Lifecycle and accounting

| Stored state | Normal transitions and guards |
| --- | --- |
| `DRAFT` | Save edits or submit. Can move to `FOR_APPROVAL`, `POSTED`, or `CANCELLED` when permitted. |
| `FOR_APPROVAL` | Can move to `POSTED`, `DISAPPROVED`, or `CANCELLED`. The edit service accepts draft and for-approval records, with guards against saving a submitted JV back as a draft. |
| `DISAPPROVED`, `CANCELLED` | The status table allows returning to `FOR_APPROVAL`. Cancel and uncancel use their distinct permission checks. Approval configuration can affect which transition resolves successfully. |
| `POSTED` | Terminal in the normal JV status API. Posting requires balanced journal evidence. |

With an active approval workflow, submission targets `FOR_APPROVAL`. Otherwise a for-approval request resolves to `POSTED`. The server updates status and journal evidence transactionally and applies the configured numbering and audit fields. Use the server's state and authorization decisions in callers.

One JV can reference multiple posted CV/DV releases from the same Cash Advance when the CA setting `journalVoucherReleaseMode` is `COMBINED` (the default). In `SEPARATE` mode, the backend requires one release per JV. Other payment-voucher copying remains limited to one source. For an **Employee Advance** release, the service serializes reservation on each source, blocks another active draft or for-approval JV, and checks each copied amount plus the combined CA-wide remaining balance. A later JV may use remaining eligible amounts after partial liquidation. The existing `cvId`/`dvId` fields retain the first source of each type for legacy callers; relational source-detail rows retain every copied voucher number and are included in source queries. Submitted multi-release accounting must credit the advance account with separate CV/DV references, no more than each source's copied amount.

The **Cash Advance Disbursement** picker groups posted release sources by the persisted Cash Advance ID returned from `GET /payment-voucher-usage`. Each source carries its attributable released amount, current eligible balance, the CA's remaining balance, and its release date. The frontend shows one CA row with the sum of distinct effective releases, latest release date, and eligible balance capped at the CA's remaining balance before filtering or pagination. In `COMBINED` mode, applying that row rechecks each source and allocates the CA's remaining balance across its eligible releases in one JV. In `SEPARATE` mode, applying the row prompts for one eligible CV/DV release. Posted settlement reads the distinct CV/DV references on that JV and credits each release once. A source with a pending refund has zero eligible balance without losing its historical released amount.

The frontend derives expense or income entries from detail rows and applies configured VAT and withholding accounts. In the employee advance copy flow, `reconcileJournalVoucherAdvance` proposes advance-clearing and Employee Payable lines from net entries. The backend validates and posts the journal, while CA settlement uses the same net employee funding and displays qualifying gross expense separately. See the PHP 5,500 gross regression case in `docs/modules/cash-disbursements/cash-advance/CASH_ADVANCE_DOCUMENTATION.md` for the settlement example and payment guard.

## Contract and regression checks

- The stable module code is `JV`. Its catalog entries live in `prisma/core/seeds/moduleCatalog.ts` and `prisma/core/seeds/moduleSystemCatalog.ts`.
- Preserve `Inclusive`, `Gross Up`, and `None` as the WHT treatment values and keep the `atc*` API fields compatible. The DTO suite rejects obsolete spellings.
- Preserve source reservation by persisted release ID and relational source references. Keep posted accounting lines independent of the net CA settlement balance. Multi-release posting depends on source-specific advance-credit `refNo` values; do not collapse these to one CA-level line.

## Verification and open coverage

- `journal-voucher.service.spec.ts` covers approval-aware creation and transitions, audit, persisted voucher links, and pending, stale, and exhausted CA source reservations. The accounting, lookup, mapper, Copy From, and WHT DTO specs cover their corresponding contracts.
- The backend Cash Advance settlement suites assert net employee settlement after withholding.
- The module tests use isolated data or mocked persistence. A combined browser and database scenario for net reimbursement, excess-payment blocking, supported payment, and closing remains unverified here. Validate OCR with a real supported input separately when changing it.

## Relational transaction details

JournalVoucherDetail stores ordered source rows with a BigInt primary key and a unique (jvId, lineNumber). It includes company/branch, date, party and responsibility center IDs and snapshots, accounting amounts and tax references, source module/number, and the editor row key. Indexed nullable relationships use SetNull to retain historical snapshots when maintenance records are removed. Deleting the parent cascades its detail rows.

Account Name supports three maintenance namespaces. SERVICE references ServiceMaintenance (`service_id`). COLLECTION references a CollectionType (`collection_type_id`). DISBURSEMENT references a DisbursementType (`disbursement_type_id`). One voucher can mix all three across its lines; a line holds at most one type id (check constraint `journal_voucher_details_one_maintenance_type_check`). The option list (`GET .../maintenance-types`) still returns all three sources in one list, ordered services, disbursement types, collection types (decision 2026-12-14; whether to keep one list is open). The same id can appear under two sources, so a pick is identified by `source` and `id` together. Fixed Asset types were removed; old lines that used one keep only the snapshot name. The accountId references the selected chart account independently and must match the maintenance account mapping. This is not a PCV disbursement-type contract. Lookups are scoped to the active company.

Create and edit save relational rows in the parent transaction. Edit replaces the ordered child set, preserving client row keys for draft line reconstruction. The API retains sourceDetails for compatibility, projected from related rows with decimal amounts serialized as numbers and BigInt identifiers as strings. detailId exposes the database row ID while id retains the stable editor key. Frontend party changes send/clear the selected party ID and code with the name.

The migration at prisma/books/migrations/20261109130000_journal_voucher_details/migration.sql creates the table, indexes and foreign keys and backfills legacy JSON rows. Ambiguous or missing legacy lookup matches retain snapshots and nullable IDs. The following migration, prisma/books/migrations/20261109140000_remove_journal_voucher_source_details/migration.sql, verifies the detail row backfill count before dropping source_details. There is no runtime JSON detail fallback. Source usage, status submission, reference filters and Cash Advance settlement read the relational rows. Deploy the migration before the updated backend. Migration execution and live database/browser validation are separate from unit tests.

Schema layout places JournalVoucher directly before JournalVoucherDetail, and JournalEntryHeader directly before JournalEntryDetail. Scalar fields are grouped by ownership, source references, accounting values and audit metadata, followed by relationships and indexes. Maintenance reverse relationships are grouped with their model relationships. Draft accounting lines and attachments remain separate active header fields. The sourceDetails API property remains a projection of related rows; it is not a database column.

## Transaction number setup and API surface

JV has no GET /transaction-number endpoint. The frontend reads Auto/Manual mode from the Transaction Number Setup bootstrap and gets the Auto preview from `GET /system-administration/transaction-number-sequences/:moduleId/temporary-preview` (2026-11-29; it no longer formats the number itself). Under Auto the number field is read-only in add and edit mode. Prefix, suffix, padding, temporary counter and Auto/Manual mode come from that shared setup. Preview does not allocate a number. Backend create, update and posting continue to use the shared company/branch sequence helpers inside the write transaction. The server applies numbering permissions, scope and duplicate checks. Auto-numbered drafts and pending approvals retain temporary numbering according to the existing JV lifecycle.

The obsolete suggestion service, custom client/query hook, generated request declarations and OpenAPI path are removed together. Lookup, maintenance, payment-source usage, Copy From, audit, view, detail, create, update and status endpoints have active callers and remain part of the module contract. The controller regression asserts that numbering preview is not exposed as a dedicated route.

Relational detail responses prefer vatTypeId and atcId over older textual snapshots for tax selection identity. The frontend resolves those IDs to current source keys. The detail mapper regression asserts that VAT/ATC IDs survive reopening, avoiding blank selected labels when snapshots use older codes.
