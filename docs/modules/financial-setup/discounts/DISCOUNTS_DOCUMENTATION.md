# Discounts Backend Documentation

Discounts (`DSM`) defines the sales and purchase discounts a company grants or receives, for example *Senior Citizen Discount* or *Prompt Payment*. Each discount is a percentage or a fixed amount, and each has its own contra account in the Chart of Accounts. The module creates that account automatically under the system discount parent. The controller, services, DTOs, account utility and seed live in `src/books/financial-setup/discounts/`.

## Persistence and API

The Books Prisma schema at `prisma/books/models/maintenance.prisma` defines the following record.

| Record | Storage and constraints |
| --- | --- |
| `Discount` (`discounts`) | One row per discount per company. `companyId` + `name` and `companyId` + `chartAccountId` are each unique, so every discount has its own account. Stores `name` (150), `description` (500, empty string when blank), `type` (`SALES`, `PURCHASES`), `valueType` (`PERCENTAGE`, `FIXED`), `value` (Decimal 18,4), `status` (`ACTIVE`/`INACTIVE`), `chartAccountId` (`onDelete: Restrict`), user audit IDs, timestamps and `deletedAt`. |

JWT-protected version 1 API under `/financial-setup/discounts` (`discounts.controller.ts`).

| Endpoint | Contract and owner |
| --- | --- |
| `GET /` | Paginated list (`DiscountsService.findAll`). Query: `search` (name, description, account code or title), `type`, `valueType`, `status`, `page`, `limit`, `sortBy` (default `name`), `sortDirection`. Returns `{ discounts, statistics: { totalDiscounts, activeDiscounts, inactiveDiscounts, purchaseDiscounts, salesDiscounts, percentageDiscounts }, pagination, permissions }`. Needs `DSM:view`. |
| `GET /options` | Active, non-deleted discounts for pickers (`DiscountLookupService.findOptionsForCompanyUser`); optional `search` (name), `type`, `valueType`. `value` is returned as a decimal string. Company access only. |
| `GET /options/:type` | Same, filtered by type from the path (upper-cased, hyphens to underscores). Only `sales` and `purchases` match the enum; anything else returns 400 `Discount option type must be sales or purchase.` |
| `GET /:id` | One discount with `permissions`. Needs `DSM:view`. 404 `Discount definition not found.` |
| `POST /` | Create (`CreateDiscountDto`: `name`, `description`, `type`, `valueType`, `value`, `status`). Needs `DSM:create`. |
| `POST /import` | `{ discounts: CreateDiscountDto[] }`, all in one transaction. Needs `DSM:create`. |
| `PATCH /:id` | Partial update, status included. Needs `DSM:update`. |

There is no separate status endpoint and no delete endpoint.

## Discount account

`utils/discount-chart-account.util.ts` `resolveDiscountChartAccount` runs on create, on import, and on any update that sends `name` or `type`.

1. It finds the parent by system tag and level: `Discounts Sales Parent` for Sales, `Discounts Purchase Parent` for Purchases (`SystemAccountGroups.discountManagement`).
2. The account title is `Sales Discount - <name>` or `Purchase Discount - <name>` (`getGeneratedDiscountAccountTitle`).
3. If a non-deleted account with that title already exists under the parent (case-insensitive), it is reused.
4. Otherwise it creates a Specific, posting, active contra account with the next free code. Sales discounts get a debit Revenue account; Purchase discounts get a credit Expense account. The account copies the parent's groups, statement section and currency, uses the title as report alias, and gets the description `Generated from Discounts for <title>.`

Picked account on create (user decision 2026-12-16, used by Accounting Setup): `CreateDiscountDto.chartAccountId` is optional. When it is sent, `findPickedDiscountChartAccount` uses that account instead of the generated one. It must belong to the company, be active, be a posting account, and have the discount group's account type (Sales: REVENUE, Purchases: EXPENSE); otherwise the create fails with 400. `UpdateDiscountDto` omits the field: an update that sends `name` or `type` still resolves the generated account, as before.

The create message includes the account: `Discount created successfully. Saved with Account Code - Account Title: <code> - <title>.`

## Business rules

- **Name.** Required after trim (`Discount name is required.`). Unique per company, case-insensitive, among non-deleted rows (409 `A discount with this name already exists.`).
- **Value.** Zero or more, up to 4 decimals (`Discount value must be zero or greater.`). A percentage cannot exceed 100 (`Percentage discount value cannot exceed 100.`). The check also runs on update against the merged values.
- **Import.** Rejects duplicate names in the upload, ignoring case and extra spaces (`Duplicate discount in upload: …`), and names that already exist (`Discount already exists: …`). All rows are saved or none.
- **Status.** Inactive discounts leave `/options`. A status change does not touch the discount's account.
- **Rename or retype.** Links the discount to the account for the new title and type: an existing one is reused, otherwise a new one is created. The old account stays active in the chart.
- **Seeding.** `seed/discounts.seed.ts` creates the company defaults, for example Prompt Payment (5%), Trade Discount (7.5%), Volume Sales Discount (10%), Senior Citizen Discount (20%) and PWD Discount (20%), with their accounts. Seeded accounts keep `whoCreated` null.

## Permissions and access

- `DSM:view` for the list and detail; `DSM:create` for create and import; `DSM:update` for update and status. Admin and Super Admin pass through the reserved-role bypass. Responses include `permissions` with `includeImport`.
- `/options` and `/options/:type` need only company access.
- Discounts are company-wide; there is no branch scope.

## Regression checks and verification limits

| Spec | Covers |
| --- | --- |
| `discounts.service.spec.ts` | Active percentage options scoped to the company; percentages above 100 rejected. |
| `lookups/discount-lookup.service.spec.ts` | Lookup filters and decimal serialization. |
| `utils/discount-chart-account.util.spec.ts` | Reuse of an existing account with the same title; purchase contra-expense creation with the next code; sales contra-revenue creation keeping a system-created audit value. |

These are mocked unit tests. Rename and retype account behavior and import rollback have no test.

## Known gaps and open items

- **Fixed 2026-12-10.** `GET /options/:type` accepts `sales` and `purchases` (any case). The error message used to say "sales or purchase", a spelling the route rejects; it now says `Discount option type must be sales or purchases.` Every frontend caller sends `SALES`. Services accepts both spellings for its own `options/:type`.
- **Suspected Bug.** Renaming a discount to a title whose account is already linked to another discount hits the `companyId + chartAccountId` key. The error is mapped to `A discount with this name already exists.`, which does not describe the real conflict.
- **Current Implementation.** A rename or type change leaves the previous generated account active and unlinked in the Chart of Accounts.
- **Current Implementation.** `DiscountsService.findOptions` duplicates the lookup service and no route calls it.
