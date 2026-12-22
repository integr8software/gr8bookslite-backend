# Funds Backend Documentation

Funds (`FUND`) manages petty cash and revolving funds: who holds each fund, which account it uses, how it is funded, its cash position, custodian turnover, and closure. A fund is funded by a Cash or Disbursement Voucher, or opened from an existing position. It is spent through Petty Cash Vouchers (PCV) or Revolving Fund vouchers (RF), replenished through PCR/RFR, and counted on PCF/RF Count Sheets. The controller, services, DTOs and utilities live in `src/books/financial-setup/funds/`. Voucher-side rules are in `docs/modules/cash-disbursements/fund-vouchers/FUND_VOUCHERS_DOCUMENTATION.md`, and count rules in `docs/modules/cash-disbursements/pcf-rf-count-sheet/PCF_RF_COUNT_SHEET_DOCUMENTATION.md`.

## Persistence and API

Table `funds` was added by migration `20261127100000_fund_management`.

| Record | Storage and constraints |
| --- | --- |
| `Fund` (`funds`) | Company and branch. `fundCode` and `fundName` are each unique per company. `classification` (`FundClassification`: `PETTY_CASH`, `REVOLVING_FUND`) and `accountingMethod` (`IMPREST` default, `FLUCTUATING`). Required links, all `Restrict`: `custodianPartyId` (Party), `responsibilityCenterId`, `fundAccountId` (ChartAccount). Optional links: `projectId` (`SetNull`), `cashOverAccountId` (physical column `cash_over_short_account_id`), `cashShortAccountId`. Also stores `currencyCode`, `remarks`, `status` (`FundStatus`: `PENDING`, `ACTIVE`, `SUSPENDED`, `FOR_CLOSURE`, `CLOSED`), `activatedAt`, `closureInitiatedAt`, `closedAt`, audit columns and `deletedAt`. |
| Balance snapshot columns | `authorized_amount`, `expected_cash_amount`, `reserved_amount`, `available_amount`, `outstanding_paid_amount`, `pending_replenishment_amount`, `balance_refreshed_at`. These are a cache for the list; see Balance. |
| `FundOpening` (`fund_openings`) and `FundOpeningItem` (`fund_opening_items`) | Existing Fund opening; see below. Migration `20261202100000_fund_opening`. |
| Voucher links | CV/DV headers carry `fundId` and `fundSourcePurpose` (`ESTABLISHMENT`, `INCREASE`). OR/AR/CR carry `fundId` and `fundReturnPurpose` (`DECREASE`, `CLOSURE`). PCV/RF carry `fundId`, `openingSource` and `fundOpeningId`. Count-sheet settlement documents carry `pcfRfCountSheetId`. |

JWT-protected version 1 API under `/financial-setup/funds` (`funds.controller.ts`).

| Endpoint | Contract and owner |
| --- | --- |
| `GET /` | List (`FundsService.findAll`). Query: `search`, `classification`, `status`, `custodianPartyId`, `responsibilityCenterId`, `branchUnitId`, `page`, `limit`, `sortBy` (`fundCode`, `fundName`, `classification`, `status`, `createdAt`, `updatedAt`). Returns funds with the balance snapshot, statistics (`totalFunds`, `activeFunds`, `pendingFundingFunds`, `suspendedFunds`, `forClosureFunds`, `closedFunds`), pagination and permissions. Needs `FUND:view`. |
| `GET /options?classification&statuses&branchUnitId` | Selectable funds, `ACTIVE` by default. Each option carries its fund account (no balance; use `/:id/balance`). Company access only. |
| `GET /:id/balance?asOf` | Balance computed from documents at a cutoff (default now). 400 `asOf must be a valid date-time.` Company access only. |
| `GET /:id/history?from&to&page&limit` | Cash movements with opening and running balances, custodian periods, count summaries and non-cash audit events. Default page size 50, maximum 500. Needs `FUND:view`. |
| `GET /:id`, `GET /:id/audit-trail?all=true` | Detail; audit trail (latest 6 unless `all=true`). Need `FUND:view`. |
| `POST /` | Create (`CreateFundsDto`). Needs `FUND:create`. |
| `PATCH /:id` | Update (`UpdateFundsDto`, partial). Needs `FUND:update`. |
| `PATCH /:id/status` | `{ status: ACTIVE \| SUSPENDED \| FOR_CLOSURE, remarks? }`. Needs `FUND:update`. |
| `POST /:id/turnover` | `{ countSheetId, remarks? }`: custodian turnover. Needs `FUND:update`. |
| `POST /:id/close` | `{ remarks? }`. Needs `FUND:update`. |
| `PATCH /:id/responsibility-center` | `{ responsibilityCenterId, reason }`. Needs `FUND:update`. |
| `GET /:id/opening`, `GET /:id/opening/candidates` | Existing Fund opening and its adoptable vouchers. Need `FUND:view`. |
| `POST /:id/opening` | Save an opening; optional `submit`. Needs `FUND:update`. |
| `PATCH /:id/opening/status` | `SUBMIT`, `RECALL` or `CANCEL`. Needs `FUND:update`. |

There is no delete endpoint.

## Setup rules (confirmed by the user 2026-11-27)

- **Custodian.** `utils/funds-custodian.util.ts` requires an `ACTIVE` `EMPLOYEE` Party of the active company, so a direct API call cannot bypass the employee picker. One employee may hold several funds.
- **Responsibility Center and Project.** Must be active records of the company (`The Responsibility Center is inactive.`, `The Project is inactive.`). They are checked only when the value is being set.
- **Fund account.** An active posting **Asset** account of the company (`The Fund Account must be a posting account.`, `The Fund Account must be an asset account.`). It is checked only when set.
- **Default fund account (decision 2026-12-15).** `GET financial-setup/funds/default-accounts` (`FUND:view`) returns the Default Accounts roles Petty Cash Fund (`CD:PETTY_CASH_FUND`) and Revolving Fund (`CD:REVOLVING_FUND`) per classification. It returns null when a role is unset or its account no longer fits. The form prefills only a new fund with it, follows a classification change only while the account is still the prefilled one, and never replaces the user's own pick. Saving still checks the account as above.
- **Cash Over and Cash Short accounts (2026-12-02).** Both optional, clearable and editable after funding; both changes are audited. Cash Over must be an active posting Revenue account; Cash Short an active posting Expense account. An unchanged legacy Cash Over assignment is kept even if it is an Expense account; a newly assigned one must be Revenue. The old names `cashOverShortAccountId` and `cashOverShortAccount` remain aliases for Cash Over, and an explicit new field wins over the legacy input, including null. Migration `20261204110000_separate_fund_cash_short_account` adds the Cash Short link without changing existing assignments or journals. Overage recognition credits Cash Over. When Cash Short is set, shortage write-offs must debit it; funds without it keep manual write-off selection. The frontend prefills the matching JV account. Shortage recovery still credits the write-off account the user picked.
- **Fund code.** Comes from the numbering-only modules `PCF` (petty cash) and `RFF` (revolving fund); `RF` is already the Revolving Fund voucher module. The default prefix is the module code, editable in Transaction Number Setup.
- **Name.** Required (`Fund Name is required.`) and unique per company.
- **Currency.** Defaults to the company base currency.
- **Branch.** Must be an active branch of the company (`Select an active branch.`).

## Lifecycle

| Transition | Rule |
| --- | --- |
| Create | Starts `PENDING` (pending funding). |
| `PENDING` to `ACTIVE` | Automatic, on the first received funding or an approved opening. Sets `activatedAt`. |
| `ACTIVE` and `SUSPENDED` | `PATCH /:id/status` switches between them (suspend and reactivate use `FUND:update`). |
| `ACTIVE` or `SUSPENDED` to `FOR_CLOSURE` | `PATCH /:id/status` starts closure and stamps `closureInitiatedAt`. New spending is rejected; replenishment is still allowed. |
| `FOR_CLOSURE` to `ACTIVE` | Cancels closure (`Fund closure cancelled successfully.`). Rejected while a live closure return exists. |
| `FOR_CLOSURE` to `CLOSED` | `POST /:id/close` only. |

Any other transition returns `A <status> fund cannot be set to <status>.` Once a fund leaves `PENDING`, changes to custodian, currency, branch or fund account are rejected. The responsibility center can still change through the ordinary update, but a funded fund needs `responsibilityCenterReason` (see below). Fund Type never changes, because the fund code follows it. A `CLOSED` fund cannot be edited or reassigned. Create, update (with old and new values), suspend, reactivate, closure, turnover and reassignment are written to the audit log (entity `Fund`).

### Funding (decision 2026-11-28)

A fund is established or increased by a CV or DV that copies from it (Copy From module `FUND`). The voucher's approval is the authorization. `services/fund-lifecycle-sync.service.ts` validates on save:

- ESTABLISHMENT needs a `PENDING` fund and no other live (Draft, For Approval, Posted, Closed) establishment CV/DV, and no live opening.
- INCREASE needs an `ACTIVE` fund.
- The payee must be the custodian and the currency the fund currency. On submission every debit line must use the fund account.
- A fund payment cannot also copy from another source.

**Receipt.** The custodian has the money when the posted CV's cash is released (decision 2026-12-02; previously when the CV was posted), or when every check of the DV is `RELEASED` or `CLEARED`. A DV without checks counts when posted; this is the same gate as Cash Advance. `FundLifecycleSyncService.syncForVoucher` runs after CV/DV save, status change (including Approval Management), every CV cash release change and every DV check status change. Undoing the only funding returns the fund to `PENDING`; this is rejected once cash was released from the fund.

### Returns, counts, turnover and closure (confirmed 2026-11-28)

- **Returns.** OR, AR or CR Copy From Fund with `fundReturnPurpose` `DECREASE` or `CLOSURE`. Amounts are net credits to the fund account and affect cash only when posted. One live closure return per fund.
- **Count discrepancies.** Settled through linked OR/AR/CR/JV documents (`pcfRfCountSheetId`). Posted fund-account effects adjust expected cash without rewriting the count. Draft and for-approval documents reserve settlement capacity; only posted ones mark a discrepancy settled. No journal is generated automatically. Later counts snapshot the net posted settlement baseline (migration `20261129110000_count_settlement_baseline`), which is needed before a closure count after an earlier permanent write-off.
- **Turnover (`POST /:id/turnover`).** The fund must be `ACTIVE` or `SUSPENDED`. The count sheet must be the fund's latest approved, settled `TURNOVER` count naming an active incoming employee who is not the current custodian. Pending funding, replenishment or returns, approved unreleased vouchers (`Release or cancel the approved vouchers of the outgoing custodian before the turnover.`), stale counts, and cash released after the count all block turnover. The custodian changes atomically under the fund lock; historical snapshots and the fund's responsibility center are unchanged.
- **Responsibility center change (decision 2026-12-22, replaces `PATCH /:id/responsibility-center`).** `PATCH /:id` with a new `responsibilityCenterId` and, once the fund is funded, `responsibilityCenterReason` (`Enter the reason for changing the Responsibility Center.`). The center must be active. Besides the `UPDATE` audit, a `REASSIGN_RESPONSIBILITY_CENTER` audit records old -> new and the reason. Existing documents keep their center; no journal or balance changes. The separate endpoint was removed because it duplicated the update under the same `FUND:update` permission.
- **Close (`POST /:id/close`).** Needs `FOR_CLOSURE` (`Initiate the closure of fund <code> first.`), an approved, settled closure count taken after closure started, and no outstanding or reserved vouchers (`Replenish or cancel every outstanding voucher of the fund before closing it.`). It also needs no pending payments or returns (`Post or cancel the pending payments and returns of the fund first.`) and zero expected cash. Remaining allocation plus net posted settlement adjustments must reconcile to zero. Permanent write-offs are allowed: return all remaining cash; a full write-off needs no zero-value receipt. Closing ends the custodian assignment and allocation at `closedAt`. Historical cutoffs keep the allocation and all original movements. Reversing a linked document stays blocked if it would change a closed fund's cash balance.
- **Cash release** needs an `ACTIVE` fund; `SUSPENDED`, `PENDING`, `FOR_CLOSURE` and `CLOSED` are rejected after the fund lock is taken.

## Balance

`FundBalanceService.getBalance(companyId, fundId, { asOf })` (`services/fund-balance.service.ts`):

| Amount | Calculation |
| --- | --- |
| Authorized | Received funding (including an approved opening's allocation) |
| Expected cash | Authorized + received replenishment − released PCV/RF |
| Reserved | Approved, unreleased PCV/RF |
| Available | Expected cash − reserved |
| Outstanding paid | Released − received replenishment |
| Pending replenishment | Open (Approved) PCR/RFR not yet received; a subset of outstanding paid |

Everything is cut off at `asOf`. The DV check release time counts, so a check released at 2:00 PM is not received for a 10:00 AM cutoff on the same day.

**Snapshot (decision 2026-11-28).** `FundBalanceService.refreshSnapshot` re-derives the cached columns inside every cash-moving transaction (`FundLifecycleSyncService.syncFund`), under the fund row lock. `FundBalanceService.lockFund` takes that lock with a Prisma write of the fund row held until commit; there is no advisory lock. The list reads the cache; `GET /:id/balance` and the count sheet always compute from documents. Never edit the cache directly.

## Existing Fund opening (decision 2026-12-01)

A `PENDING` fund is set up in one of two ways. **New Fund** uses an establishment CV/DV and is activated on receipt. **Existing Fund** is for a fund that already operated before setup: an approved opening records its position at a cutoff.

- **Records.** `FundOpening`: cutoff, allocation, actual cash, outstanding total, status (`DRAFT`, `FOR_APPROVAL`, `APPROVED`, `DISAPPROVED`, `CANCELLED`), attachments, and submit, approve, disapprove and cancel stamps. `FundOpeningItem`: `APP_VOUCHER` or `EXTERNAL`, source identity, voucher date, supplier, historical gross/VAT/EWT/net evidence, remaining amount, attachments. The migration is additive: no backfill and no inferred fund links. A partial unique index keeps one live (draft, submitted or approved) opening per fund. `transactionNo` is `${fundCode}-OPN${n}`.
- **Equation.** Actual cash + Σ remaining amounts must equal the authorized allocation to the centavo (`Prisma.Decimal`), checked before submission and again on approval. There is no automatic shortage or overage and no checks-on-hand component; a fund holding checks at the cutoff needs a separately reviewed setup.
- **App vouchers.** A PCV/RF can be adopted only when it is `APPROVED` and released by the cutoff. It must not be linked to a fund, must match the fund's company, branch, currency and classification, and must not be in another live opening. It must have no live PCR/RFR line, so its remaining amount is its full amount; partly replenished vouchers are rejected. Their expense was never booked (PCV/RF post no journal), so they keep ordinary replenishment accounting.
- **External vouchers.** Expenses already booked and credited to the fund account. Reference, date (on or before the cutoff), supplier and evidence are required; the reference is unique per company and classification. The remaining amount may not exceed the net paid amount; a valid zero is kept and never replaced by gross.
- **Exclusivity and locks.** Opening save, submit, approval and cancel take the fund row lock first. An opening cannot be prepared while a live establishment CV/DV exists, and `validateFundSource` rejects an establishment while a live opening exists. Adopted voucher rows are locked (Prisma row write) and re-validated on approval.
- **Approval.** Submit uses `resolveSubmissionApproval(..., 'FUND', allocation)`: `FOR_APPROVAL` when a rule applies (self-approval when the rule allows it), otherwise approved at once. Rules are configured on the Funds (`FUND`) module in Approval Management (decision 2026-12-02; the separate `FOPN` module was removed). `FOPN` remains only as the approval transaction reference type, and `getApprovalModuleScope` maps it to `FUND`. There is no direct "Approve Fund" path; the fund stays `PENDING` until approval.
- **Approval effect (`FundOpeningService.activate`, one transaction).** Adopted vouchers get the fund link, `openingSource = APP_VOUCHER` and `fundOpeningId`; their original release and history are kept. Each external item becomes a PCV/RF with `openingSource = EXTERNAL`, status `APPROVED`, `releasedAt` = cutoff, amount = remaining, and one line charged to the fund account with no VAT/EWT. The approved opening counts as funding at the cutoff, and `syncFund` activates the fund. No CV/DV, payment or journal is created.
- **Cutoff.** Before the cutoff the opening has no effect. Opening vouchers count from `max(releasedAt, cutoff)` (`getFundSpendAt`), so historical spend is never subtracted from opening cash. A later PCV/RF release dated before the cutoff is rejected.
- **Cancel and correct.** Draft and submitted openings can be cancelled; `FOR_APPROVAL` can be recalled. An approved opening can be cancelled (reason required) only while the fund has no later activity: other PCV/RF, PCR/RFR, CV/DV, count sheets, OR/CR/AR/JV, turnover or closure. Cancelling soft-deletes the external vouchers, unlinks adopted ones, keeps history and returns the fund to `PENDING`. To correct an opening, create a new one and approve it again.
- **Locked vouchers.** PCV/RF status changes and undo release reject opening vouchers.

## Accounting method (decision 2026-12-01)

- `accountingMethod` is `IMPREST` (default) or `FLUCTUATING`; it is independent of Fund Type, and all four combinations are supported. Migration `20261203100000_fund_accounting_method` is additive; existing funds became `IMPREST`, verified because no code path wrote a PCV/RF journal before this change.
- It is chosen on create. It can change only while the fund is `PENDING` with no live opening and no live establishment CV/DV (`FundLifecycleSyncService.hasLiveFundSetup`, checked under the fund lock). Any other status is rejected server-side.
- There is no conversion workflow. A future conversion would need suspension, a count, settlement and a method snapshot.
- The method decides Release Cash posting and how a replenishment is booked; see "Fund accounting method" in the Fund Vouchers documentation.
- Not included: a flexible fluctuating funding policy (allocation still changes only through establishment and increase payments and returns) and a fund GL balance read. An opening's GL balance is not verified against the fund account; post it through the existing opening-balance process.

## Authorized Fund Amount (decision 2026-12-22)

- `Fund.authorizedLimitAmount` is the approved ceiling of the cash a fund may hold. It is separate from the derived `authorizedAmount` (received allocation), which stays the 2026-11-27 source of truth for balances.
- Create and update accept `authorizedLimitAmount`. A different amount creates a `FundLimitRequest` (`fund_limit_requests`, number `<fundCode>-AFA<n>`) resolved with `resolveSubmissionApproval(..., 'FUND', amount)`:
  - no matching rule, or the saving user is on the approval path → `APPROVED` now and the fund limit is set;
  - otherwise `FOR_APPROVAL`. Approval Management lists it as reference type `FLMT` (module scope `FUND`); final approval calls `FundLimitService.approve`. Disapprove → `DISAPPROVED`, Return for Revision → `RETURNED`; the user saves the fund again to request another amount.
  - `PATCH /:id/limit/status` with `RECALL` cancels a request awaiting approval. Only one request may wait per fund.
- The limit may not be set below received allocation plus funding payments not yet received.
- **Hard cap.** On submission, an Establishment/Increase CV/DV (`validateFundSource`) and an Existing Fund opening (`submit`) need an approved limit, and received allocation + other live funding payments + this amount must not exceed it. The voucher being edited is replaced, not double counted. Drafts are not capped.
- Migration `20261222100000_fund_authorized_limit` backfills the limit with the current allocation for funds that already hold cash.
- Fund responses add `authorizedLimitAmount` and `pendingLimitRequest`. List and detail `permissions` add `canCreateCv` / `canCreateDv` for the Give Funds links.
- **Default Cash Over / Cash Short.** Roles `CD:CASH_OVER` (standard account `4040000007` Cash Over) and `CD:CASH_SHORT` (`6900000005` Cash Short) are returned by `GET /default-accounts` as `cashOver` / `cashShort` and prefill new funds. Both roles and both fund fields accept any active posting account (no revenue/expense restriction). They are optional, an exception to the 2026-12-18 "every role required" rule, so existing companies are not sent back into Accounting Setup.

## Permissions and access

- `FUND:view` for the list, detail, history, audit trail and opening reads; `FUND:create` for create; `FUND:update` for update, status (suspend, reactivate, closure), turnover, close and opening writes (including a responsibility center change). Admin and Super Admin pass through the reserved-role bypass.
- `GET /options` and `GET /:id/balance` need only company access; consuming modules check their own permission.
- `PCF` and `RFF` are numbering-only modules; `FUND` is in the Financial Setup sidebar (`src/common/access/sidebar/module-system-sidebar-catalog.spec.ts`).

## Regression checks and verification limits

| Spec | Covers |
| --- | --- |
| `funds.service.spec.ts` | Custodian type, status and company; inactive center; non-posting account; several funds per employee; locked fields after funding; suspend and reactivate; separate Cash Over and Cash Short persistence, any posting account type accepted (2026-12-22), clearing and legacy preservation; accounting-method changes. |
| `services/fund-balance.service.spec.ts` | Requirement §17.1 example; `asOf` cutoff before and after a replenishment receipt; unreceived funding; opening cases; historical balances. |
| `services/fund-lifecycle-sync.service.spec.ts` | Establishment and increase validation (duplicate, status, payee, currency, account); Authorized Fund Amount cap (missing limit, over limit, exact limit, edited voucher, drafts); activation on receipt; undo rules; Cash Over credit and Cash Short debit; opening cases; lifecycle gates; lock-before-read ordering. |
| `services/fund-opening.service.spec.ts`, `utils/fund-opening-settlement.util.spec.ts` | Opening save, equation, candidates, approval, cancel; allocation checked against the Authorized Fund Amount. |
| `services/fund-limit.service.spec.ts` | Authorized Fund Amount: no rule or approver user approves at once; other users wait For Approval; unchanged amount; one pending request; not below committed cash; approval applies the limit. |
| `utils/fund-voucher-journal.util.spec.ts` | Fluctuating Release Cash journal lines: expense and fund, VAT and withholding split, supplier and custodian on lines, one fund credit per voucher. |

All specs mock Prisma. Real PostgreSQL concurrency, migrations and UAT need a prepared database and are not covered.

## Known gaps and open items

- **Suspected Bug.** No Funds endpoint checks branch membership. A branch-scoped user with `FUND` permissions can read and change funds of any branch of the company. Cash Advance settlement, by contrast, checks branch membership. Needs a decision on whether funds are branch-restricted.
- **Documentation Mismatch (fixed here).** The previous doc said the fund account must be a posting account. The code also requires it to be an **Asset** account. It also listed only `ACTIVE` to `SUSPENDED` and back as status changes, but `PATCH /:id/status` also starts and cancels closure.
