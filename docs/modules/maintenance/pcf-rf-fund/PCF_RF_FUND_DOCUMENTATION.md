# PCF/RF Fund Maintenance

PCF/RF Fund Maintenance (module code `PRFM`) keeps the company's petty cash funds (PCF) and revolving funds (RF). PCF/RF Count Sheets pick a fund and snapshot its code, name and authorized amount. Added 2026-11-23 to replace the typed `PCF-001`/`RF-001` codes and the 5,000 default.

Source: `src/books/maintenance/pcf-rf-fund/`. Table `pcf_rf_funds` (books migration `20261123100000_pcf_rf_funds_and_count_sheet_approval`).

## API

`/api/v1/maintenance/financial-management/pcf-rf-funds`

- `GET /` lists funds, filtered by `fundType`, `isActive` and `search`. It is readable with PRFM VIEW **or** PRCS VIEW, so count-sheet users can pick a fund.
- `GET /:id`
- `POST /` (PRFM CREATE)
- `PATCH /:id` (PRFM UPDATE). The fund type cannot change.
- `PATCH /:id/status` with `{ isActive }` (PRFM UPDATE). Funds are deactivated, never deleted.

## Rules

- `fundCode` is unique per company and stored upper case.
- `fundType` is `PETTY_CASH` or `REVOLVING_FUND`.
- `custodianPartyId` is optional and must be a party of the company.
- `authorizedAmount` is 0 or more, rounded to 2 decimals.
- `branchUnitId`, when given, must be an active head office, branch or satellite.
- A deactivated fund stays on existing count sheets but cannot be selected for new ones.

## Known limits

- A custodian can be changed but not cleared once set.
- `PRFM` has no default role grants.

## Tests

- `src/books/maintenance/pcf-rf-fund/pcf-rf-fund.service.spec.ts`
