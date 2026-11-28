# Fund Maintenance (`FUND`)

Backend module `src/books/maintenance/fund-maintenance/`. Table `funds` (migration `20261127100000_fund_management`).

## Model

- `Fund`: company, branch, `fundCode` (unique per company), `fundName` (unique per company) and `classification` (`FundClassification`: `PETTY_CASH`, `REVOLVING_FUND`).
- Required links:
  - `custodianPartyId` (Party, Restrict)
  - `responsibilityCenterId` (Restrict)
  - `fundAccountId` (posting ChartAccount, Restrict)
- Optional link: `projectId` (SetNull).
- Other fields: `currencyCode`, `remarks`, `status` (`FundStatus`: `PENDING_FUNDING`, `ACTIVE`, `SUSPENDED`, `CLOSED`), `activatedAt`, audit columns and `deletedAt`.
- No authorized amount or balance column. Both are derived from fund documents in a later phase.

## Rules (confirmed by the user 2026-11-27)

- **Custodian:** `utils/fund-maintenance-custodian.util.ts` requires an ACTIVE `EMPLOYEE` party of the active company, so a direct API call cannot bypass the employee picker. One employee may hold several funds.
- **Responsibility Center and fund account:** must be active records of the company. The account must also be a posting account. Both are checked only when the value is being set.
- **Fund code:** from the numbering-only modules `PCF` (petty cash) and `RFF` (revolving fund). `RF` is already the Revolving Fund voucher module. The default prefix is the module code, editable in Transaction Number Setup.
- **Lifecycle:**
  - New funds start `PENDING_FUNDING`.
  - `PATCH :id/status` allows only `ACTIVE` to `SUSPENDED` and back.
  - Once a fund leaves `PENDING_FUNDING`, changes to custodian, responsibility center, currency or branch are rejected with 400.
  - Fund Type never changes after creation, because the fund code follows it.
  - A `CLOSED` fund cannot be edited.
- **Permissions:** `FUND:view|create|update`. Suspend and reactivate use `update`. The `GET options` endpoint only needs company access; consuming modules check their own permission.
- **Audit:** create, update (with old -> new values), suspend and reactivate go to the audit log (entity `Fund`).

## Endpoints (`/api/v1/maintenance/fund-maintenance`)

- `GET /`: list with statistics and permissions.
- `GET /options?classification&statuses&branchUnitId`: selectable funds, `ACTIVE` by default.
- `GET /:id`, `GET /:id/audit-trail`.
- `POST /`, `PATCH /:id`, `PATCH /:id/status`.

## Tests

- `fund-maintenance.service.spec.ts`: custodian type, status and company; inactive center; non-posting account; several funds per employee; locked fields after funding; suspend/reactivate.
- `src/common/access/sidebar/module-system-sidebar-catalog.spec.ts`: `PCF`/`RFF` are numbering-only; `FUND` is in the Financial Maintenance sidebar.
