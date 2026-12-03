# Fund Vouchers: Petty Cash Voucher (`PCV`) and Revolving Fund (`RF`)

Backend modules `src/books/cash-disbursement/petty-cash-voucher/` and `src/books/cash-disbursement/revolving-fund/`. Both spend from one accountable fund (`docs/modules/maintenance/fund-maintenance/FUND_MAINTENANCE_DOCUMENTATION.md`).

## Statuses (confirmed by the user 2026-11-28)

- `DRAFT`, `FOR_APPROVAL`, `APPROVED` (was `SAVED`; migration `20261128100000_fund_lifecycle_links`), `DISAPPROVED`, `CANCELLED`, `CLOSED`.
- `APPROVED` comes only from final approval, or from a submit without an active approval rule.
- An approved voucher can only be cancelled. Uncancel returns it to `DRAFT` so it is approved again.
- `CLOSED` is set by the system when the voucher is fully replenished (Phase 4).
- Journal entries depend on the fund's Accounting Method (decision 2026-12-01, see "Fund accounting method" below): an `IMPREST` fund's PCV/RF write no journal and the replenishment DV/CV posts the expense; a `FLUCTUATING` fund's PCV/RF post their journal on Release Cash. PCR/RFR never post.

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

- `FundLifecycleSyncService.syncForVoucher` runs on every CV/DV save, status change, approval, CV cash release change and DV check change. For each PCR/RFR the voucher pays, it sums the received lines (CV posted with its cash released, decision 2026-12-02; DV with every check released or cleared, or posted without checks).
- Fully received: the replenishment becomes `CLOSED` with `closedAt` = the last receipt time; each source PCV/RF whose amount is covered by closed replenishments becomes `CLOSED` with `closedAt` = the latest of those closings. The fund's balance snapshot is refreshed.
- When the payment is no longer received (check release undone, voucher cancelled), both reopen to `APPROVED` with `closedAt` cleared.

## Tests

- `petty-cash-replenishment.service.spec.ts`: copying from another fund or an unreleased voucher is rejected; a replenishment cannot be submitted without a fund.
- `fund-lifecycle-sync.service.spec.ts`: full receipt closes the PCR and its PCV at the receipt time; a partial receipt keeps both open; undoing the payment reopens both.

## Fund opening vouchers and historical settlement (decision 2026-12-01)

- A PCV/RF with `openingSource` belongs to an Existing Fund opening (see the Fund Maintenance documentation). `APP_VOUCHER` = adopted app voucher; `EXTERNAL` = historical voucher already booked, created on opening approval with `externalReferenceNo`, status APPROVED and `releasedAt` = opening cutoff. Neither is released again; status changes and undo release reject them. The responses expose `openingSource` and `externalReferenceNo`.
- **No mixing:** a PCR/RFR whose sources include an EXTERNAL opening voucher must contain only such lines (`assertOpeningSettlementLines`). Its lines take no disbursement type and no VAT/EWT. The server stores the fund account on those lines (`historicalLineAccount`).
- **Settlement accounting:** the CV/DV paying such a replenishment debits the fund account and credits cash/bank for the remaining amount, with no VAT/EWT (`assertOpeningSettlementPayment` in the PCR/RFR copy sources). The historical expense and taxes are not posted again. Ordinary and adopted vouchers keep their existing expense/VAT/EWT accounting. The frontend copy uses the stored line account when a line has no disbursement type.
- Receipt, close/reopen and reversal reuse the existing CV/DV receipt sync unchanged.
- **Pre-existing drift, not changed:** RF Copy From consumption reads `revolvingFundNo` text, while RFR save validation reads the `revolvingFundId` FK. PCR/RFR lines without a voucher number skip source validation.

## Fund accounting method (decision 2026-12-01)

The method is stored on the fund (`Fund.accountingMethod`, `IMPREST` default or `FLUCTUATING`); see the Fund Maintenance documentation for selection and locking.

- **Imprest:** Release Cash moves the fund only (memo). The replenishment CV/DV debits the expense, input VAT and EWT lines of the copied PCR/RFR.
- **Fluctuating Release Cash:** `release()` posts a journal in the same transaction as the cash movement, through `postFundVoucherReleaseJournal` (`maintenance/fund-maintenance/utils/fund-voucher-journal.util.ts`). It writes one `JournalEntryHeader` with `referenceType` `PCV`/`RF`, status `Posted`, `transactionDate` = release time. Per line:
  - Dr expense: net of VAT, or gross when there is no VAT.
  - Dr input VAT.
  - Cr EWT payable.
  - Cr fund account: net payable.

  VAT and EWT accounts are the tax's default account, as Tax Maintenance shows it (first active recognition posting rule, company mapping `TXM`). The server checks each line to the centavo and posts the stored amounts. A missing expense or tax account, an unbalanced line or a voucher without a branch rejects the release, and nothing is written.
- **Undo Release:** sets that journal to `Cancelled` (the CV/DV cancel convention; no reversing entry, nothing is deleted). A later release replaces the cancelled journal, because the table holds one journal per document. Undo is still blocked once the voucher is in a replenishment.
- **Journal numbers:** `allocateJournalEntryNumber` (`src/common/utils/journal-entry-number.util.ts`) is shared by CV, DV, PCV and RF (advisory lock namespace 7082).
  - **Suspected bug, not changed:** APV (7081), CM (7083), DM (7084), SI (7085), receipts and billing (9081) use other namespaces, and JV uses a single-bigint key, so they do not serialize with this group on the company-wide `jeno`.
- **Recognized sources:** a source PCV/RF is *recognized* when `openingSource = EXTERNAL` or it has a `Posted` release journal (`isRecognizedSource`, `findPostedFundVoucherIds`).
  - The journal decides, never the fund's current method.
  - Recognized sources are replenished exactly like the historical vouchers above: fund-account line, no disbursement type, no VAT/EWT, amount = net payable. The CV/DV debits the fund account and credits cash/bank.
  - The PCV/RF Copy From candidates already present recognized vouchers that way, and the RF candidate exposes `expenseRecognized`.
  - A PCR/RFR stays all recognized or none: mixing them needs two replenishments, which is a known limitation of requirement 15.4.
  - Adopted opening app vouchers were never posted, so they replenish to expense under both methods.
- **Responses:** PCV/RF expose `fundAccountingMethod` and `releaseJournal { jeno, status }` (view only).
- **Not supported yet:**
  - method conversion;
  - linking period-end accrual JVs to PCV/RF (post a reversing JV next period, or the replenishment recognizes the expense again);
  - a Fund GL balance read;
  - server-side PCV/RF VAT/EWT computation (the amounts are still client-supplied);
  - server enforcement that an unrecognized replenishment line debits an expense.
- **Tests:**
  - `utils/fund-voucher-journal.util.spec.ts`: line math, balance check, missing accounts, Posted/Cancelled handling.
  - The release cases in `petty-cash-voucher.service.spec.ts`: Imprest writes no journal, Fluctuating posts, undo cancels.
  - The recognition cases in `utils/fund-opening-settlement.util.spec.ts`.
  - `src/common/utils/journal-entry-number.util.spec.ts`.
  - All mock Prisma.
