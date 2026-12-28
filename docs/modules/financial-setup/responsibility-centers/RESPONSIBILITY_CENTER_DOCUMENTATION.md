# Responsibility Centers Backend Documentation

Responsibility Centers (`RC`) is the company's hierarchy of cost, revenue, profit and investment centers: departments, branches, projects, warehouses, sales territories and similar units. Transactions tag lines and headers with a center for reporting, and Funds requires one. Each center has a system classification (financial type) and a type (category), and the code is suggested from both. The controller, services, DTOs, defaults utility and seed live in `src/books/financial-setup/responsibility-centers/`. The 2026 refactor is recorded in `docs/modules/financial-setup/responsibility-centers/responsibility-center-refactor-analysis.md`, `…-implementation-plan.md` and `…-verification.md`.

## Persistence and API

The Books Prisma schema at `prisma/books/models/maintenance.prisma` defines the following records.

| Record | Storage and constraints |
| --- | --- |
| `ResponsibilityCenterClassification` (`responsibility_center_classifications`) | Global system rows (not per company): `code` and `name` each unique, `trackingBehavior`, `isSystem`, `status`. Defaults: `CC` Cost Center (expenses), `RC` Revenue Center (revenue), `PC` Profit Center (revenue and expenses), `IC` Investment Center (revenue, expenses and assets). |
| `ResponsibilityCenterType` (`responsibility_center_types`) | Global types under a classification: `name` (120) and `codePrefix` (20) are each unique per classification. Also `description`, `sortOrder`, `isRequired`, `status`. Type names map one-to-one to the `ResponsibilityCenterCategory` enum: Corporate (`CORP`), Division (`DIV`), Department (`DEPT`), Section (`SEC`), Team (`TEAM`), Branch (`BR`), Building (`BLDG`), Project (`PROJ`), Business Unit (`BU`), Region (`REG`), Salesman (`SM`), Warehouse (`WHSE`), Outlet (`OUT`), Sales Territory (`ST`), Fleet (`FLEET`). |
| `ResponsibilityCenter` (`responsibility_centers`) | One row per center per company. `companyId` + `code` and `companyId` + `name` are each unique. Stores `typeId` (`Restrict`), `code` (50), `name` (150), `category` and `financialType` (both derived from the type), `manager` (150, free text), `parentId` (self relation `ResponsibilityCenterHierarchy`, `Restrict`), `status` (`ACTIVE`/`INACTIVE`), `description` (500), user audit IDs, timestamps and `deletedAt`. |

JWT-protected version 1 API under `/financial-setup/responsibility-centers` (`responsibility-centers.controller.ts`).

| Endpoint | Contract and owner |
| --- | --- |
| `GET /` | Paginated list. Query `GetResponsibilityCenterListQueryDto`: `search` (code, name, manager, description, parent name), `status`, `category`, `financialType`, `typeId`, `classificationId`, `page`, `limit`, `sortBy` (default `code`), `sortDirection`. Returns centers, statistics (`totalCenters`, `activeCenters`, `inactiveCenters`, `departmentCenters`, `branchCenters`, `projectCenters`), pagination and permissions. Needs `RC:view`. |
| `GET /options` | Active, non-deleted centers for pickers (`ResponsibilityCenterLookupService.findOptionsForCompanyUser`), optional `typeId`, `classificationId`, `search`. Company access only. |
| `GET /options/:type` | Same with `:type` as a **type ID** (not a name). |
| `GET /tree` | Centers nested by parent. Needs `RC:view`. |
| `GET /classifications` | Active classifications. Needs `RC:view`. |
| `GET /types?classificationId` | Active types, optionally of one classification. Needs `RC:view`. |
| `GET /code-suggestion?typeId` | The next code for a type. Needs `RC:create`. |
| `GET /:id` | One center. Needs `RC:view`. 404 `Responsibility center not found.` |
| `POST /` | Create (`CreateResponsibilityCenterDto`). Needs `RC:create`. |
| `PATCH /:id` | Partial update. Needs `RC:update`. |
| `PATCH /:id/status` | `{ status }`, with hierarchy cascade. Needs `RC:update`. |

There is no delete endpoint.

## Code and type

- **Type resolution.** A write sends `typeId`, optionally with `classificationId`; the type must belong to that classification (`Selected type does not belong to the selected classification.`). Legacy clients may instead send `category` and `financialType`, which map to the default type name and classification. A missing or inactive type returns `Selected responsibility center type is not available.` `category` and `financialType` are always derived from the type. A type name outside the enum map returns `Custom responsibility center types are not supported until type maintenance is enabled.`, and no type name is silently mapped to Team.
- **Code.** If `code` is blank on create, the service generates `<classification code>-<type prefix>-<NNN>`, for example `CC-DEPT-001`. The number is one more than the highest existing number for that prefix in the company; prefixes are regex-escaped. A sent code is trimmed and upper-cased. Codes are unique per company (409 `A responsibility center with this code already exists.`). Generation runs inside the create transaction after a row lock on the type (`responsibilityCenterType.update` of `updatedAt`), which serializes auto codes for that prefix until commit. A side effect is that the type's `updatedAt` moves. `GET next-code` takes no lock, so its preview can be taken by a concurrent create.
- **Name.** Required and unique per company (409 `A responsibility center with this name already exists.`). A database race returns `A responsibility center with this code or name already exists.`

## Hierarchy and status

- **Parent.** On create it must be an active center of the same company (`Parent responsibility center is inactive.`). On update (a move), an inactive parent is allowed (user decision 2026-12-10): an active center moved under it is set to Inactive together with its descendants, in the same transaction, and the response reads `Responsibility center moved and set to inactive because its parent is inactive.` The edit drawer lists inactive parents (marked Inactive) and its save confirmation warns how many active sub-centers become inactive. It cannot be the center itself (`A responsibility center cannot be its own parent.`) or one of its descendants (`Parent center creates a circular hierarchy.`). Moving a center does not change its code.
- **Status endpoint.** `PATCH /:id/status` with `INACTIVE` inactivates the center and every descendant. With `ACTIVE` it activates the center, every descendant, and every ancestor up to the root. It fails with `Cannot activate a responsibility center because its parent no longer exists.` when an ancestor is missing. The response message is always `Responsibility center status updated successfully.`
- **Status in `PATCH /:id`.** Changes only that center; there is no cascade (see Known gaps).
- Inactive centers leave `/options`. Inactivation does not check Funds or open transactions that use the center. Funds change their center through `PATCH /financial-setup/funds/:id`; a funded fund needs `responsibilityCenterReason`.

## Seeding

`seed/responsibility-center.seed.ts` upserts the global classifications and types, then `seedCompanyResponsibilityCenterDefaults` adds the company's default centers, keyed by code so existing centers are kept.

## Permissions and access

- `RC:view` for the list, tree, detail, classifications and types; `RC:create` for create and code suggestion; `RC:update` for update and status. Admin and Super Admin pass through the reserved-role bypass.
- `/options` and `/options/:type` need only company access.
- Centers are company-wide; there is no branch scope.

## Regression checks and verification limits

| Spec | Covers |
| --- | --- |
| `responsibility-centers.service.spec.ts` | Type-scoped code generation with escaped prefixes; code uniqueness in the active company only; cycle rejection; company-scoped lookup; inactivating a whole descendant branch; activating a descendant branch; activating ancestors and descendants of a sub-parent; type and classification mismatch; no silent mapping of custom type names to Team. |
| `lookups/responsibility-center-lookup.service.spec.ts` | Relationship filters and type name mapping. |

These are mocked unit tests. The refactor verification doc lists the manual QA and migration checks.

## Known gaps and open items

- **Fixed 2026-12-10.** `PATCH /:id` used to change `status` on that center only. It now runs in one transaction and applies the same cascade as `PATCH /:id/status` (descendants on deactivation; ancestors and descendants on activation), using the parent after the update. Covered by `responsibility-centers.service.spec.ts`.
- **Documentation Mismatch (corrected 2026-12-10).** An earlier version of this doc said a center could be moved under an inactive parent without a status change. That was wrong: `PATCH /:id` rejected an inactive parent. The move rule is now the user decision described under Parent.
- **Fixed 2026-12-10.** Code generation used raw SQL `pg_advisory_xact_lock(companyId)`, against the 2026-12-01 no-raw-SQL-lock preference. It now locks the type row through Prisma (see Code above).
- **Current Implementation.** On create, the name check runs before the transaction. Two concurrent creates with the same name hit the database key and return the combined code-or-name message.
- **Current Implementation.** `ResponsibilityCentersService.findOptions` duplicates the lookup service and no route calls it.
- **Documentation Mismatch (fixed here).** The previous doc described `/options/:type` as filtered "by type" without saying `:type` is a type ID. It also did not describe the status cascade to ancestors on activation.

## Upload history

The frontend imports validated rows through the create endpoint and records the result with POST /upload-history. The event is stored in the core audit log with the authenticated uploader's user ID, account name and login email, timestamp, source file name or manual source, import mode, attempted count, created center IDs, codes and names, and any failure reason. The page reads recent events from GET /upload-history. Older events use the linked user account for the uploader name and email. A partially completed import remains visible with its successful rows and failure summary.
