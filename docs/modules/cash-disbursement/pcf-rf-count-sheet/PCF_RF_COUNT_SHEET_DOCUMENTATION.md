# PCF/RF Count Sheet

PCF/RF Count Sheet (module code `PRCS`) counts a petty cash fund (PCF) or revolving fund (RF) by denomination and reconciles it with the custodian's unreleased Disbursement Voucher checks and outstanding PCVs/RFs. It was named Count Sheet (`CS`) until 2026-11-22; the module was still in development, so it was renamed everywhere.

Source: `src/books/cash-disbursement/pcf-rf-count-sheet/`. Frontend guide: `gr8bookslite-frontend` `packages/src/products/books/agents/cash-disbursement/pcf-rf-count-sheet/README.md`.

## Rename (2026-11-22)

- **Books migration** `20261122100000_pcf_rf_count_sheet`:
  - renames `petty_cash_count_*` tables to `pcf_rf_count_sheet*`, along with their keys, indexes and sequences, so data is kept;
  - renames `total_checks_on_hand` to `total_unreleased_checks`;
  - updates `module_code`/`module_scope` values `CS` to `PRCS` in books tables.
- **Core migration** `20261122100000_pcf_rf_count_sheet_module_code` renames module and permission `CS` to `PRCS`, the sidebar key, and the table-preference keys in place. Role grants and numbering setups keep their ids.
- **Seeds:** `moduleCatalog`, `moduleSystemCatalog`, `masterDefaultRoleCatalog` and `seedModuleFields` use `PRCS`.
- **Numbering:** `PRCS` is registered in `TransactionNumberRecordSources`. `CS` was missing there before.
- **Customized reports:** the preview DTO field is `pcfRfCountSheetId`, and the data binding is `totalUnreleasedChecks`.
- **Customized report layouts (2026-11-23):** Petty Cash and Revolving Fund count sheets each keep their own layout per branch, under layout codes `PCCS` and `RFCS` (`customized-reports.service.ts`). `PRCS` stays the module code but is not a layout code. An unsaved layout returns `{ report: null }` so the frontend prints its default, which is the same for both. The preview rejects a sheet whose fund type does not match the code.

## Funds, approval and count time (2026-11-23)

- **Books migration** `20261123100000_pcf_rf_funds_and_count_sheet_approval`:
  - creates `pcf_rf_funds` (fund master, module `PRFM`; see `docs/modules/maintenance/pcf-rf-fund/PCF_RF_FUND_DOCUMENTATION.md`);
  - renames the reserved `petty_cash_fund_id` to `fund_id` (old values cleared) with a foreign key;
  - converts `count_time` text such as `2:00 PM` to `14:00` and defaults it to `12:00`;
  - converts `status` to the enum `PcfRfCountSheetStatus`: `Submitted` becomes `SAVED`, everything else `DRAFT`;
  - adds `approved_by_user_id`, `disapproved_*` and `cancelled_*`, and clears the old typed `approved_at`;
  - **drops** the typed signatory columns `prepared_by_*`, `witnessed_by_*`, `approved_by_name/title`.
- **Core seeds:** module `PRFM` (PCF/RF Fund Maintenance) in `moduleCatalog`, `moduleSystemCatalog` and `seedModuleFields`. No default role grants.
- **Approval Management** knows reference type `PRCS` (pending list, approve, disapprove, audit target). Approval sets `SAVED`, `approvedByUserId` and `approvedAt`; there is no posting and no number change. Rule amount = `authorizedFundAmount` (**Unverified Assumption**).

## Rules

- **Fund type** `PETTY_CASH` or `REVOLVING_FUND` is required on create and cannot change afterwards.
- **Fund** `fundId` is required. It must belong to the company, match the fund type and be active (an inactive fund the sheet already uses is accepted). Every editable save snapshots `fundCode`, `pettyCashFundName` and `authorizedFundAmount` from the fund; clients no longer send them.
- **Custodian** `custodianPartyId` is a company party, with a name snapshot. It defaults to the fund's custodian; without one it is required. `GET custodian-default` returns the party whose `userId` is the logged-in user.
- **Location** defaults to the fund's location.
- **Count time** is validated as 24-hour `HH:mm`. Responses normalize older text when it can be read.
- **Statuses** `DRAFT`, `FOR_APPROVAL`, `SAVED`, `DISAPPROVED`, `CANCELLED`:
  - A save sends `status` `DRAFT` or `FOR_APPROVAL`. Submitting becomes `FOR_APPROVAL` when PRCS has an active approval rule with approvers, otherwise `SAVED` immediately with the submitter as approver.
  - Only `DRAFT` and `DISAPPROVED` sheets can be updated. Only `DRAFT` sheets can be deleted.
  - The first submit assigns the final sheet number; a recalled or disapproved sheet keeps it.
  - `PATCH :id/status`: `DRAFT` from For Approval or Disapproved (UPDATE), or from Saved when approval is off; `CANCELLED` from For Approval, Saved or Disapproved (CANCEL; a Draft is deleted instead); `SAVED` from Cancelled when approval is off (UNCANCEL). Approve and disapprove are only in Approval Management.
- **Same fund and date:** `GET duplicates?fundId&countDate&excludeId` returns For Approval and Saved sheets of that fund and date. It is a warning only; saving is never blocked.
- **Signatories** are not stored. The customized report fills `preparedByName` (creator), `approvedByName` (approver) and leaves `witnessedByName` blank.
- **Denominations** come from `currency_denominations`, which is reference data per currency (PHP seeded, bills and coins). Read it through `GET /api/v1/maintenance/currency-denominations`. Quantities are whole numbers of 0 or more, and the amounts are computed by the server.
- **Unreleased checks** (`PcfRfCountSheetSourcesService.findUnreleasedChecks`):
  - DVs with status `POSTED` or `CLOSED`, not deleted, whose header `partyId` is the custodian.
  - DV checks come from `listDisbursementVoucherChecks`: a single-check DV uses `paymentDetails.checkNo` and the DV amount; a multi-check DV lists each line `checkNo`, with the amount taken from the bank-line credit, or else the net payable of its debit lines.
  - Checks with a `RELEASED` row in `disbursement_voucher_check_releases` are excluded.
  - Draft, For Approval, Disapproved and Cancelled DVs are excluded; a cancelled DV counts as voided.
- **Outstanding vouchers** (`findOutstandingVouchers`):
  - PCVs (petty cash) or RFs (revolving fund) whose header `partyId` is the custodian and whose status is `SAVED` or `CLOSED`.
  - A voucher is excluded only when a replenishment in `FOR_APPROVAL`, `SAVED` or `CLOSED` (not deleted) holds it. A Draft, Disapproved or Cancelled replenishment does not exclude it.
- **Save:** clients do not send checks or vouchers. Create and every save of an editable sheet pull both lists inside the transaction. A submitted sheet (For Approval, Saved, Cancelled) cannot be edited and keeps its snapshot.
- **Totals:** actual fund on hand = cash + unreleased checks − outstanding vouchers; over/(short) = actual − authorized amount. The formula is unchanged by the rename; the open policy question is kept in the frontend known issues (K9).

## Disbursement Voucher check release

- **Endpoints:**
  - `GET /api/v1/cash-disbursement/disbursement-voucher/:id/checks` lists the DV checks with their release status.
  - `PATCH /api/v1/cash-disbursement/disbursement-voucher/:id/checks/release` with `{ checkNo, status: RELEASED|UNRELEASED, releasedAt, releasedTo, remarks, correctionReason }`.
- **Where releases are stored:** in `disbursement_voucher_check_releases`, unique by DV and check number. Detail-line fields would miss single-check DVs, which keep the check in the header `paymentDetails` JSON.
- **Rules:**
  - The DV must be `POSTED` or `CLOSED`, and the check number must be on the DV.
  - Releasing needs DV UPDATE, a release date and who received the check.
  - Changing or undoing a `RELEASED` check is an authorized correction: DV UPDATE plus a required `correctionReason`.
- **Audit:** each change writes a DV audit event ("Check Released" or "Check Release Corrected") with the previous and new values.
- **No journal entry:** the DV already posted the disbursement, so a release only records the hand-over.

## Tests

- `pcf-rf-count-sheet.service.spec.ts` (fund snapshot and validation, approval-aware submit, edit/delete locks, status actions, duplicates, count time)
- `src/books/maintenance/pcf-rf-fund/pcf-rf-fund.service.spec.ts`
- `src/books/system-administration/approval-management/approval-management.service.spec.ts` (`PCF/RF Count Sheet` block)
- `services/pcf-rf-count-sheet-sources.service.spec.ts`
- `mappers/pcf-rf-count-sheet.mapper.spec.ts`
- `src/books/cash-disbursement/disbursement-voucher/utils/disbursement-voucher-checks.util.spec.ts`
- `src/books/cash-disbursement/disbursement-voucher/services/disbursement-voucher-check-release.service.spec.ts`
