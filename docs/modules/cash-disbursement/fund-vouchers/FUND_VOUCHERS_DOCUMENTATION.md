# Fund Vouchers: Petty Cash Voucher (`PCV`) and Revolving Fund (`RF`)

Backend modules `src/books/cash-disbursement/petty-cash-voucher/` and `src/books/cash-disbursement/revolving-fund/`. Both spend from one accountable fund (`docs/modules/maintenance/fund-maintenance/FUND_MAINTENANCE_DOCUMENTATION.md`).

## Statuses (confirmed by the user 2026-11-28)

- `DRAFT`, `FOR_APPROVAL`, `APPROVED` (was `SAVED`; migration `20261128100000_fund_lifecycle_links`), `DISAPPROVED`, `CANCELLED`, `CLOSED`.
- `APPROVED` comes only from final approval, or from a submit without an active approval rule.
- An approved voucher can only be cancelled. Uncancel returns it to `DRAFT` so it is approved again.
- `CLOSED` is set by the system when the voucher is fully replenished (Phase 4).
- These documents write no journal entries; the replenishment DV/CV posts the expense (imprest policy).

## Fund link

- `fundId` (required on submission) with `fundCodeSnapshot`, `fundNameSnapshot`, and the fund custodian snapshot `custodianPartyId`, `custodianCodeSnapshot`, `custodianNameSnapshot`. The custodian always comes from the fund; the requestor (`partyId`) stays independent.
- `FundLifecycleSyncService.resolveSpendingFund` re-validates the fund on every save: it must be `ACTIVE`, of the matching classification (PCV: `PETTY_CASH`, RF: `REVOLVING_FUND`), of the voucher's branch (when the fund has one), and in the voucher currency.
- The Responsibility Center defaults from the fund on the screen and stays editable for the expense allocation.

## Release Cash

- `PATCH :id/release` (`releasedAt` optional, ISO date-time, Manila time without an offset, default now; not in the future) records that the custodian handed out the cash. Permission: `update`.
- Needs an `APPROVED` voucher with a fund. It takes the fund lock and is rejected when the voucher `amount` (net payable = cash out) is more than the fund's expected cash.
- `PATCH :id/release/undo` (`reason` required) clears the release. It is blocked once the voucher is in a non-cancelled replenishment.
- A released voucher cannot be cancelled until its release is undone.
- Only released vouchers reduce the fund's expected cash, can be replenished and count as outstanding on the count sheet. Approved, unreleased vouchers are the fund's reserved amount.
- Save, status change, approval (also through Approval Management), release and undo refresh the fund's balance snapshot (`FundLifecycleSyncService.syncFund`).
- Migration `20261128120000_fund_links` backfills `released_at = approved_at` for vouchers already approved.

## Tests

- `petty-cash-voucher.service.spec.ts`, `revolving-fund.service.spec.ts`: status transitions; a voucher cannot be submitted without a fund.
- `src/books/maintenance/fund-maintenance/services/fund-lifecycle-sync.service.spec.ts`: fund eligibility (pending, wrong classification, other branch, other currency) and a release over the cash on hand.

# Replenishments: Petty Cash Replenishment (`PCR`) and Revolving Fund Replenishment (`RFR`)

Backend modules `src/books/cash-disbursement/petty-cash-replenishment/` and `src/books/cash-disbursement/revolving-fund-replenishment/` (decision 2026-11-28).

## Fund link

- `fundId` (required on submission) with `fundCodeSnapshot` and `fundNameSnapshot`. The fund is re-validated on every save with `FundLifecycleSyncService.resolveSpendingFund`.
- The header party is always the fund custodian (`partyId`, `partyCodeSnapshot`, `partyNameSnapshot` are overwritten from the fund). The screen shows it read-only as Fund Custodian; RFR no longer shows a free Requestor Name.

## Copy From PCV / RF

- The candidates (`GET .../copy-from/candidates?fundId=`) list only `APPROVED` vouchers of that fund whose cash is released (`releasedAt` set). PCV consumption is read from the `pettyCashVoucherId` link, not the reference text.
- On save every copied voucher must be paid from the replenishment's fund and released. RFR no longer requires the RF party to match: an RF's party is its requestor, the RFR's party the custodian.
- Partial replenishment (remaining gross and disburse amount per voucher) is unchanged.

## Closing

- `FundLifecycleSyncService.syncForVoucher` runs on every CV/DV save, status change, approval and DV check change. For each PCR/RFR the voucher pays, it sums the received lines (CV posted; DV with every check released or cleared, or posted without checks).
- Fully received: the replenishment becomes `CLOSED` with `closedAt` = the last receipt time; each source PCV/RF whose amount is covered by closed replenishments becomes `CLOSED` with `closedAt` = the latest of those closings. The fund's balance snapshot is refreshed.
- When the payment is no longer received (check release undone, voucher cancelled), both reopen to `APPROVED` with `closedAt` cleared.

## Tests

- `petty-cash-replenishment.service.spec.ts`: copying from another fund or an unreleased voucher is rejected; a replenishment cannot be submitted without a fund.
- `fund-lifecycle-sync.service.spec.ts`: full receipt closes the PCR and its PCV at the receipt time; a partial receipt keeps both open; undoing the payment reopens both.
