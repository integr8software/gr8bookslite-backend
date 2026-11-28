# PCF/RF Count Sheet

PCF/RF Count Sheet (module code `PRCS`) counts a petty cash fund (PCF) or revolving fund (RF) by denomination and reconciles it with the custodian's unreleased Disbursement Voucher checks and outstanding PCVs/RFs. It was named Count Sheet (`CS`) until 2026-11-22; the module was still in development, so it was renamed everywhere.

Source: `src/books/cash-disbursement/pcf-rf-count-sheet/`. Frontend guide: `gr8bookslite-frontend` `packages/src/products/books/agents/cash-disbursement/pcf-rf-count-sheet/README.md`.

## Schema history

The module was still in development on branch `FEAT/CountSheet-CA`, so its branch migrations were consolidated before the merge into develop (2026-11-23).

- **Books migration** `20261122100000_pcf_rf_count_sheet` is the main PCF/RF books migration. It:
  - renames `petty_cash_count_*` tables to `pcf_rf_count_sheet*`, along with their keys, indexes and sequences, so data is kept;
  - renames `total_checks_on_hand` to `total_unreleased_checks`;
  - adds the custodian party, the detail snapshots, `disbursement_voucher_check_releases` and `currency_denominations`;
  - updates `module_code`/`module_scope` values `CS` to `PRCS` in books tables;
  - converts `count_time` text such as `2:00 PM` to `14:00` and defaults it to `08:00` (8:00 AM);
  - converts `status` to the enum `PcfRfCountSheetStatus`: `Submitted` becomes `SAVED`, everything else `DRAFT`;
  - adds `approved_by_user_id`, `disapproved_*` and `cancelled_*`, and clears the old typed `approved_at`;
  - **drops** the typed signatory columns `prepared_by_*`, `witnessed_by_*`, `approved_by_name/title`;
  - adds the responsibility center (`responsibility_center_id` with code and name snapshots) and `attachments`.
- **Legacy columns dropped:** `petty_cash_fund_id`, `petty_cash_fund_name`, `fund_code`, `counted_by` and `location` are dropped. Before the drop, any typed fund name, fund code, location or counted-by values are appended to `remarks` as "Legacy count details: Fund <name> (<code>), Location <location>, Counted by <name>", so older sheets keep that history. `petty_cash_fund_id` was a reserved id with no table behind it and is dropped without a copy.
- **Books migration** `20261123120000_pcf_rf_count_sheet_custodian_snapshots` renames `custodian_name` to `custodian_name_snapshot` (widened to 255, names kept) and adds `custodian_code_snapshot`, filled from the linked employee party. Both follow the `party_code_snapshot` / `party_name_snapshot` convention of other transactions.
- **Core migration** `20261122100000_pcf_rf_count_sheet_module_code` renames module and permission `CS` to `PRCS`, the sidebar key, and the table-preference keys in place. Role grants keep their ids.
- **Removed:** the PCF/RF Fund master (`pcf_rf_funds`, module `PRFM`) was built on the branch and removed before the merge. It never reached develop. Its seed entries are gone, so `seedModules` marks any `PRFM` module and permission rows inactive.

## Numbering

- Petty Cash and Revolving Fund sheets have independent sequences, keyed by the numbering-only modules `PCCS` (Petty Cash Count Sheet) and `RFCS` (Revolving Fund Count Sheet) (`PcfRfCountSheetNumberingModuleCodes` in the service).
- `numberingOnly` catalog modules (`prisma/core/seeds/moduleCatalog.ts`) get no permission row and are left out of the plan module lists, so they never reach navigation or role setup. Access comes from `PRCS`.
- `PRCS` is a `transaction` module, not a `registry` module, so it no longer has a sequence of its own. Earlier `PRCS` sequence rows are kept but unused.
- Both sequences share the company-wide unique `sheetNo`. Number generation passes an `isIssued` / `isUsed` check across both fund types, so identical prefixes never collide.
- The same codes `PCCS` and `RFCS` are also the customized report layout codes.

## Customized reports

- The preview DTO field is `pcfRfCountSheetId`, and the data binding for checks is `totalUnreleasedChecks`.
- Petty Cash and Revolving Fund count sheets each keep their own layout per branch, under layout codes `PCCS` and `RFCS` (`customized-reports.service.ts`). `PRCS` stays the module code but is not a layout code.
- An unsaved layout returns `{ report: null }` so the frontend prints its default, which is the same for both. The preview rejects a sheet whose fund type does not match the code.
- Header bindings: `fundTypeLabel`, `custodianName`, `responsibilityCenter`, `responsibilityCenterCode`, `documentNo`, `documentDate`, `countTime`. Fund, fund code, location and counted-by are no longer bound.

## Approval and audit

- **Approval Management** knows reference type `PRCS` (pending list, approve, disapprove, audit target). Approval sets `SAVED`, `approvedByUserId` and `approvedAt`; there is no posting and no number change. Rule amount = `authorizedFundAmount`.
- **Audit:** create, update, submit, recall, cancel, uncancel and delete write audit events with module `PCF/RF Count Sheet` and entity type `PcfRfCountSheet`, which the transaction Audit Trail reads. Approve and disapprove are audited by Approval Management.
- **Attachments and OCR:** `attachments` holds attachment metadata, as on Disbursement Vouchers. OCR uses module code `PRCS` (default config "Cash Count Sheet" in `ocr-maintenance.defaults.ts`) for scan-and-store only. No field auto-fills.

## Rules

- **Fund type** `PETTY_CASH` or `REVOLVING_FUND` is required on create and cannot change afterwards. It selects the number sequence and the outstanding-voucher source.
- **Custodian** `custodianPartyId` is a company party, with `custodianCodeSnapshot` and `custodianNameSnapshot` taken on every editable save (the API returns the same names; the report bindings stay `custodianName` and `custodianCode`). When it is left out on create, the server uses the party linked to the logged-in user (`userId`). Without either it is required. The user may choose another party of the company. `GET custodian-default` returns the linked party for the form.
- **Responsibility center** `responsibilityCenterId` is optional. It must belong to the company and be active; an inactive center the sheet already uses is accepted. Code and name are snapshotted.
- **Authorized fund amount** is entered on the sheet. A draft may keep zero; submitting requires an amount greater than zero.
- **Date of Count / Time of Count** (`countDate`, `countTime`) record when the physical cash count took place. Time of Count is validated as 24-hour `HH:mm`; new sheets default to `08:00` (8:00 AM) in the form and the database. Responses normalize older text when it can be read.
- **Open** is the frontend label of a new, unsaved sheet, as in Petty Cash Voucher. It is not stored: the first save creates a `DRAFT` (or submits it).
- **Statuses** `DRAFT`, `FOR_APPROVAL`, `SAVED`, `DISAPPROVED`, `CANCELLED`:
  - A save sends `status` `DRAFT` or `FOR_APPROVAL`. Submitting becomes `FOR_APPROVAL` when PRCS has an active approval rule with approvers, otherwise `SAVED` immediately with the submitter as approver.
  - Only `DRAFT` and `DISAPPROVED` sheets can be updated. Only `DRAFT` sheets can be deleted.
  - The first submit assigns the final sheet number; a recalled or disapproved sheet keeps it.
  - `PATCH :id/status`: `DRAFT` from For Approval or Disapproved (UPDATE), or from Saved when approval is off; `CANCELLED` from For Approval, Saved or Disapproved (CANCEL; a Draft is deleted instead); `SAVED` from Cancelled when approval is off (UNCANCEL). Approve and disapprove are only in Approval Management.
- **Same custodian and date:** `GET duplicates?fundType&custodianPartyId&countDate&excludeId` returns For Approval and Saved sheets of that fund type, custodian and date. It is a warning only; saving is never blocked.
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
- **Totals:** actual fund on hand = cash + unreleased checks − outstanding vouchers; over/(short) = actual − authorized amount. The open policy question is kept in the frontend known issues (K9).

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

### Check statuses and Payment / Check Release (decision 2026-11-26)

- **Statuses:** `UNRELEASED` (no row or undone), `RELEASED`, `CLEARED` (encashed at the bank; needs `clearedAt`, not before the release date) and `CANCELLED` (void; needs a reason). `RELEASED` and `CLEARED` count as released. `CLEARED` and `CANCELLED` are final. Transitions: `UNRELEASED → RELEASED | CANCELLED`; `RELEASED → RELEASED (correction) | CLEARED | UNRELEASED | CANCELLED`. Rules live in `src/books/cash-disbursement/disbursement-voucher/utils/disbursement-voucher-check-status.util.ts`; migration `20261126120000_dv_check_release_statuses` adds `cleared_at`, `cleared_by_user_id`, `cancelled_at`, `cancelled_by_user_id`.
- **Count sheets** keep pulling `UNRELEASED` checks only; cancelled checks are not outstanding.
- **Payment / Check Release module (`CHKR`, named Check Releasing (`check-releasing`) until 2026-11-27):** `GET /api/v1/cash-disbursement/payment-and-check-release` lists every check of `POSTED`/`CLOSED` DVs (filters: status, bank, check date, branch, search; status counts) and `PATCH /api/v1/cash-disbursement/payment-and-check-release/status` changes one check (`dvId`, `checkNo`, `status`, ...). It reuses `DisbursementVoucherCheckReleaseService.applyStatus`, so rules and DV audit events are the same as the DV panel; permission is `CHKR` VIEW/UPDATE instead of DV. Checks are not rows (single check in the header, multi-check on lines), so the list expands DVs and pages in memory.
- **Cash Advance gate:** see `docs/modules/cash-disbursement/cash-advance/CASH_ADVANCE_DOCUMENTATION.md` ("Check release gate").

## Tests

- `pcf-rf-count-sheet.service.spec.ts` (per-type numbering, custodian default and validation, responsibility center, authorized amount, approval-aware submit, edit/delete locks, status actions, duplicates, audit, count time)
- `src/books/system-administration/approval-management/approval-management.service.spec.ts` (`PCF/RF Count Sheet` block)
- `services/pcf-rf-count-sheet-sources.service.spec.ts`
- `mappers/pcf-rf-count-sheet.mapper.spec.ts`
- `src/books/cash-disbursement/disbursement-voucher/utils/disbursement-voucher-checks.util.spec.ts`
- `src/books/cash-disbursement/disbursement-voucher/services/disbursement-voucher-check-release.service.spec.ts`
