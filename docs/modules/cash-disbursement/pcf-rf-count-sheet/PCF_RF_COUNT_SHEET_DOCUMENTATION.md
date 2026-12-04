# PCF/RF Count Sheet

PCF/RF Count Sheet (module code `PRCS`) counts a petty cash fund (PCF) or revolving fund (RF) by denomination and reconciles it with that fund's outstanding PCVs/RFs and checks at the count time (imprest formula, decision 2026-11-28). It was named Count Sheet (`CS`) until 2026-11-22; the module was still in development, so it was renamed everywhere.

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
- **Fund link (2026-11-28):** books migration `20261128120000_fund_links` adds `fund_id` (FK `funds`), `fund_code_snapshot`, `fund_name_snapshot`, `currency_code`, `counted_at`, `total_eligible_items`, `total_fund_accounted_for` and `count_result` (enum `PcfRfCountResult`) to `pcf_rf_count_sheets`, and `is_on_hand` and `check_status_snapshot` to `pcf_rf_count_sheet_checks`. Legacy sheets keep `fund_id` NULL and their old totals; no fund is inferred from the custodian. `20261128100000_fund_lifecycle_links` renamed status `SAVED` to `APPROVED`.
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

- **Approval Management** knows reference type `PRCS` (pending list, approve, disapprove, audit target). Approval sets `APPROVED`, `approvedByUserId` and `approvedAt`; there is no posting and no number change. Rule amount = `authorizedFundAmount`.
- **Audit:** create, update, submit, recall, cancel, uncancel and delete write audit events with module `PCF/RF Count Sheet` and entity type `PcfRfCountSheet`, which the transaction Audit Trail reads. Approve and disapprove are audited by Approval Management.
- **Attachments and OCR:** `attachments` holds attachment metadata, as on Disbursement Vouchers. OCR uses module code `PRCS` (default config "Cash Count Sheet" in `ocr-maintenance.defaults.ts`) for scan-and-store only. No field auto-fills.

## Rules

- **Fund type** `PETTY_CASH` or `REVOLVING_FUND` is required on create and cannot change afterwards. It selects the number sequence and the outstanding-voucher source.
- **Fund** `fundId` is required on create and update (decision 2026-11-28). It must be of the sheet's fund type and in the company; a `PENDING` fund is rejected. Fund code and name are snapshotted.
- **Custodian, responsibility center and currency** come from the fund on every editable save. The DTO still accepts `custodianPartyId` and `responsibilityCenterId` but ignores them. `GET custodian-default` is kept but the form no longer calls it.
- **Authorized fund amount** = the fund's received funding as of the count cutoff (`FundBalanceService.getBalance(..., { asOf })`). The client value is ignored.
- **Date of Count / Time of Count** (`countDate`, `countTime`) record when the physical cash count took place. Together they give the cutoff `countedAt` (Asia/Manila), stored on the sheet. The cutoff includes the whole count minute (`HH:mm:59.999`, decision 2026-12-02): documents carry seconds, so a count at 07:46 includes a receipt posted at 07:46:12. The current minute is not "in the future". Sheets saved before this decision keep their `HH:mm:00` cutoff. Time of Count is validated as 24-hour `HH:mm`; new sheets default to `08:00` (8:00 AM) in the form and the database. Responses normalize older text when it can be read.
- **Open** is the frontend label of a new, unsaved sheet, as in Petty Cash Voucher. It is not stored: the first save creates a `DRAFT` (or submits it).
- **Statuses** `DRAFT`, `FOR_APPROVAL`, `APPROVED`, `DISAPPROVED`, `CANCELLED`:
  - A save sends `status` `DRAFT` or `FOR_APPROVAL`. Submitting becomes `FOR_APPROVAL` when PRCS has an active approval rule with approvers, otherwise `APPROVED` immediately with the submitter as approver.
  - Only `DRAFT` and `DISAPPROVED` sheets can be updated. Only `DRAFT` sheets can be deleted.
  - The first submit assigns the final sheet number; a recalled or disapproved sheet keeps it.
  - `PATCH :id/status`: `DRAFT` from For Approval or Disapproved (UPDATE); `CANCELLED` from For Approval, Approved or Disapproved (CANCEL; a Draft is deleted instead); `DRAFT` from Cancelled (UNCANCEL). An Approved sheet can only be cancelled (decision 2026-11-28). Approve and disapprove are only in Approval Management.
- **Same fund and date:** `GET duplicates?fundType&fundId&countDate&excludeId` returns For Approval and Approved sheets of that fund type, fund and date. It matches the fund, not the custodian, because one custodian can hold several funds (QA RISK-07, 2026-12-02). It is a warning only; saving is never blocked.
- **Signatories** are not stored. The customized report fills `preparedByName` (creator), `approvedByName` (approver) and leaves `witnessedByName` blank.
- **Denominations** come from `currency_denominations`, which is reference data per currency (PHP seeded, bills and coins). Read it through `GET /api/v1/maintenance/currency-denominations`. Quantities are whole numbers of 0 or more, and the amounts are computed by the server.
- **Sources** (`GET sources?fundId&countDate&countTime`, `PcfRfCountSheetSourcesService.pullForFund`) only read documents of that fund; matching the custodian is not enough:
  - **Checks:** checks of `POSTED`/`CLOSED` DVs posted by the cutoff whose `fundId` is the fund (funding) or whose lines pay the fund's PCR/RFR. A check cleared or cancelled by the cutoff is left out. A check released by the cutoff is `RELEASED`, otherwise `UNRELEASED`. Each has the key `dvId:CHECKNO`.
  - **Outstanding vouchers:** the fund's `APPROVED`/`CLOSED` PCVs or RFs released by the cutoff and not closed by it. Replenishment received by the cutoff is allocated to each PCR/RFR's lines in line order (FIFO), and only the remaining amount is listed.
- **Checks on hand:** the counter marks released checks found on hand (`onHandCheckKeys`). Unreleased checks are shown only; they are not fund money yet. A key that is not a released check of the pull is ignored.
- **Save:** clients do not send checks or vouchers, only `onHandCheckKeys`. On update without keys, the saved on-hand rows are kept. Create and every save of an editable sheet pull both lists inside the transaction. A submitted sheet (For Approval, Saved, Cancelled) cannot be edited and keeps its snapshot.
- **Totals (imprest, decision 2026-11-28):** total fund accounted for = cash on hand + outstanding vouchers + released checks on hand; over/(short) = accounted for − (authorized + prior posted settlements, see "Prior settlement baseline"); `countResult` is `BALANCED` (zero), `SHORTAGE` (negative) or `OVERAGE` (positive). `computeCountSheetTotals` in the service. The legacy columns are still filled for old readers: `totalCashAndChecks` = cash + checks on hand, `actualPettyCashOnHand` = cash.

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

### Check statuses and Cash and Check Release (decision 2026-11-26, renamed 2026-12-02)

- **Statuses:** `UNRELEASED` (no row or undone), `RELEASED`, `CLEARED` (encashed at the bank; needs `clearedAt`, not before the release date and not in the future) and `CANCELLED` (void; needs a reason). `RELEASED` and `CLEARED` count as released. `CLEARED` and `CANCELLED` are final. Transitions: `UNRELEASED → RELEASED | CANCELLED`; `RELEASED → RELEASED (correction) | CLEARED | UNRELEASED | CANCELLED`. Rules live in `src/books/cash-disbursement/disbursement-voucher/utils/disbursement-voucher-check-status.util.ts`; migration `20261126120000_dv_check_release_statuses` adds `cleared_at`, `cleared_by_user_id`, `cancelled_at`, `cancelled_by_user_id`.
- **Count sheets** list the fund's unreleased and released (not cleared) checks as of the count cutoff; cleared and cancelled checks are left out.
- **Cash and Check Release module (`CCR`; named Payment / Check Release (`CHKR`, `payment-and-check-release`) until 2026-12-02 and Check Releasing (`check-releasing`) until 2026-11-27):** `GET /api/v1/cash-disbursement/cash-and-check-release` lists the cash of every `POSTED`/`CLOSED` Cash Voucher (one row, `voucherType: 'CV'`, statuses `UNRELEASED`/`RELEASED` only) and every check of `POSTED`/`CLOSED` DVs (`voucherType: 'DV'`) (filters: status, voucher type, bank, check date or CV document date, branch, search; status counts). `PATCH /api/v1/cash-disbursement/cash-and-check-release/status` changes one row (`voucherType`, `voucherId`, `checkNo` for DV, `status`, ...). It reuses `CashVoucherCashReleaseService.applyStatus` and `DisbursementVoucherCheckReleaseService.applyStatus`, so rules and audit events are the same as on the vouchers; permission is `CCR` VIEW/UPDATE. Check clearing is kept (fund encashment depends on it) and stays in the shared `applyStatus`, ready for Bank Reconciliation to call. Checks are not rows (single check in the header, multi-check on lines), so the list expands vouchers and pages in memory.
- **Cash Advance gate:** see `docs/modules/cash-disbursement/cash-advance/CASH_ADVANCE_DOCUMENTATION.md` ("Check release gate").

## Tests

- `pcf-rf-count-sheet.service.spec.ts` (per-type numbering, fund selection and snapshots, imprest totals and count result, checks on hand, approval-aware submit, edit/delete locks, status actions, duplicates, audit, count time)
- `src/books/system-administration/approval-management/approval-management.service.spec.ts` (`PCF/RF Count Sheet` block)
- `services/pcf-rf-count-sheet-sources.service.spec.ts` (fund-only sources, cutoff, FIFO receipt allocation, cleared checks)
- `pcf-rf-count-sheet.service.spec.ts` (inclusive count minute; current minute is not in the future)
- `mappers/pcf-rf-count-sheet.mapper.spec.ts`
- `src/books/cash-disbursement/disbursement-voucher/utils/disbursement-voucher-checks.util.spec.ts`
- `src/books/cash-disbursement/disbursement-voucher/services/disbursement-voucher-check-release.service.spec.ts`

## Settlement visibility (2026-11-28)

Approved discrepancy sheets expose `settlementDocuments`, `settledAmount`, and derived `settlementStatus` (UNSETTLED/PARTIAL/SETTLED; otherwise NOT_REQUIRED). Posting a linked document never changes the original count. List `settlementStatus` filtering occurs before pagination. The frontend view links to the saved settlement documents and the list has a settlement filter and unresolved-discrepancy counter. The service spec verifies filtering and historical result preservation.

### Prior settlement baseline

A new count reconciles physical cash + outstanding vouchers + checks on hand against authorized allocation + net settlements posted by the count cutoff. `settlementAdjustmentAmount` is a server-derived snapshot; negative values represent net written-off shortages, positive values net recognized overages. This prevents recognizing a settled discrepancy again in a later count or closure count. Original approved counts retain their saved figures. Migration `20261129110000_count_settlement_baseline` adds the snapshot with default zero; it does not infer or rewrite historical counts. Apply it after `20261129100000_fund_lifecycle_completion`. Frontend reconciliation and the standard report show the original allocation, prior settlements and reconciliation basis separately. Closed funds reject new counts.

## Existing Fund opening (decision 2026-12-01)

- The approved opening's allocation is funding at its cutoff, so a count before the opening cutoff has no opening effect.
- Opening vouchers (adopted or external) are pulled as outstanding only when the count cutoff is at or after the opening cutoff (`openingSource` null or `fundOpening.openingCutoffAt <= cutoff`). Partial receipts reduce them through the existing FIFO rule.
- A count right after approval with no checks or settlements balances: actual cash + remaining opening vouchers = allocation. No opening count sheet is required; Turnover and Closure counts are unchanged.

## Fund accounting method (decision 2026-12-01)

- The count math does not change. Expected cash = authorized + settlements − outstanding vouchers, so accounted for − (authorized + settlements) equals cash + checks on hand − expected cash. One stored `overShortAmount` serves both methods, and no second discrepancy is created.
- The response exposes `fundAccountingMethod`. The form shows the method. For `FLUCTUATING` it also shows the physical position: expected cash and physical cash plus checks on hand.
- The printed report keeps the imprest layout; its variance is identical.
- Test: the equivalence cases in `pcf-rf-count-sheet.service.spec.ts`.

## Overage disposition, shortage recovery and check encashment (decision 2026-12-02, Petty Cash QA follow-up)

- **Overage recognition:** Dr Fund account / Cr the fund's configured **Cash Over** account (`cashOverAccountId`, retaining physical `funds.cash_over_short_account_id`). Newly assigned accounts must be revenue posting accounts; existing assignments remain valid unchanged. `checkSettlement` rejects recognition when the account is not set or not credited. Recognition never raises the authorized allocation.
- **Shortage write-off:** Dr the separately configured **Cash Short** expense posting account / Cr Fund. When configured, `checkSettlement` requires the debit to that account. Existing funds without Cash Short retain manual write-off selection. The JV copy flow prefills Cash Short when set; recovery receipts still use the original write-off account selected by the user.
- **Excess pending disposition:** recognized overage that is neither returned nor retained stays in expected cash but is excluded from `availableAmount` (`excessCashAmount` on the balance). It cannot be spent.
- **Excess return:** an OR/CR/AR copied from the sheet ("Count Sheet Settlement", return row) posts Dr the receiving cash or bank / Cr Fund account. Full and partial returns are allowed. The limit is the posted recognition less returns (all live receipts) less the retained amount, so neither a duplicate nor an over-return passes. A return never lowers the allocation.
- **Retention:** `PATCH /pcf-rf-count-sheet/:id/retain-excess { amount, remarks }` (Fund Maintenance update permission) keeps recognized excess in the fund as an authorized funding adjustment. It stores `retained_excess_amount`, `retained_at`, `retained_by_user_id` and `retention_remarks` on the sheet, raises the allocation and moves no cash or GL. `settlementAdjustmentAmount` is net of retentions, so later counts do not count the excess twice. Amount 0 reverses it. Pending returns count against the retainable amount.
- **Tracking:** the sheet response adds `restoredAmount` (shortage recovered or excess returned), `retainedAmount` and `remainingExcessAmount`. `settlementStatus` stays the accounting settlement (posted recognition or write-off).
- **Shortage recovery:** after a posted write-off, an OR/CR/AR copied from the sheet posts Dr Fund / Cr the write-off account, up to the posted write-off (existing rule).
- **Provisional Receipt** has no count sheet link and never settles a sheet.
- **Check encashment:** encashment is the existing **Cleared** status (labelled "Cleared / Encashed") with its `cleared_at` time. A released funding or replenishment check that is not cleared is held, not cash: `unencashedCheckAmount` is excluded from `availableAmount`, and Release Cash is limited to expected cash less unencashed checks. Funding is still received at release (2026-11-28 rule unchanged), so the fund becomes active and the allocation is unchanged. (2026-12-04) A cleared check counts as cash for the whole Manila day it cleared: the balance compares `cleared_at` with the end of the as-of Manila day, so a check cleared later that day is not held. Release and clearing dates cannot be in the future (server rejects them, 1-minute clock tolerance; the dialog sets `max` to now).
- **Checks on hand:** a key is accepted only for a check released and not cleared or cancelled at the count time (server-side, drafts included). Submitting with checks on hand needs `onHandChecksConfirmed: true`. Sources return `releasedAt` and `priorOnHandCount` so the form warns about old checks (over 30 days) and checks already reported on hand by an earlier approved count. A later approved count never makes a check ineligible by itself.
- Migration `20261204100000_fund_excess_and_cash_over_short` adds the fund column and the sheet retention columns.
- Tests: `fund-balance.service.spec.ts` (excess, encashment, retention), `fund-lifecycle-sync.service.spec.ts` (Cash Over and Short rule, return limit with retention, tracking, unencashed release guard), `pcf-rf-count-sheet.service.spec.ts` (confirmation and check eligibility).
