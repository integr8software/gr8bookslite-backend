# Fund Maintenance (`FUND`)

Backend module `src/books/maintenance/fund-maintenance/`. Table `funds` (migration `20261127100000_fund_management`).

## Model

- `Fund`: company, branch, `fundCode` (unique per company), `fundName` (unique per company) and `classification` (`FundClassification`: `PETTY_CASH`, `REVOLVING_FUND`).
- Required links:
  - `custodianPartyId` (Party, Restrict)
  - `responsibilityCenterId` (Restrict)
  - `fundAccountId` (posting ChartAccount, Restrict)
- Optional link: `projectId` (SetNull).
- Other fields: `currencyCode`, `remarks`, `status` (`FundStatus`: `PENDING`, `ACTIVE`, `SUSPENDED`, `FOR_CLOSURE`, `CLOSED`), `activatedAt`, audit columns and `deletedAt`.
- Allocation and cash balances are derived from fund documents (`services/fund-balance.service.ts`); the Fund columns cache the current result for list display.

## Rules (confirmed by the user 2026-11-27)

- **Custodian:** `utils/fund-maintenance-custodian.util.ts` requires an ACTIVE `EMPLOYEE` party of the active company, so a direct API call cannot bypass the employee picker. One employee may hold several funds.
- **Responsibility Center and fund account:** must be active records of the company. The account must also be a posting account. Both are checked only when the value is being set.
- **Fund code:** from the numbering-only modules `PCF` (petty cash) and `RFF` (revolving fund). `RF` is already the Revolving Fund voucher module. The default prefix is the module code, editable in Transaction Number Setup.
- **Lifecycle:**
  - New funds start `PENDING` (pending funding).
  - `PATCH :id/status` allows only `ACTIVE` to `SUSPENDED` and back.
  - Once a fund leaves `PENDING`, changes to custodian, responsibility center, currency or branch are rejected with 400.
  - Fund Type never changes after creation, because the fund code follows it.
  - A `CLOSED` fund cannot be edited.
- **Funding (decision 2026-11-28):** a fund is established or increased by a Cash or Disbursement Voucher that copies from it (`fundId` + `fundSourcePurpose` ESTABLISHMENT/INCREASE on the voucher header; Copy From module `FUND`). The voucher's approval is the authorization. `services/fund-lifecycle-sync.service.ts` validates it on save:
  - ESTABLISHMENT needs a `PENDING` fund and no other live (Draft, For Approval, Posted, Closed) establishment CV/DV.
  - INCREASE needs an `ACTIVE` fund.
  - The payee must be the fund custodian, the currency the fund currency, and on submission every debit line must use the fund account.
  - A fund payment cannot also copy from another source.
- **Receipt and activation:** the custodian has the money when the posted CV's cash is released (decision 2026-12-02; was "when the CV is posted"), or when every check of the DV is RELEASED or CLEARED (a DV without checks: when posted), the same gate as Cash Advance. `FundLifecycleSyncService.syncForVoucher` runs after CV/DV save, status change (also through Approval Management), every CV cash release change and every DV check status change. The first received funding sets `ACTIVE` and `activatedAt`. Undoing the only funding returns the fund to `PENDING`, and is rejected once cash was released from the fund.
- **Balance (`FundBalanceService.getBalance(companyId, fundId, { asOf })`):** authorized = received funding; expected cash = authorized + received replenishment - released PCV/RF; reserved = approved, unreleased PCV/RF; available = expected cash - reserved; outstanding paid = released - received replenishment; pending replenishment = open (Approved) PCR/RFR not yet received, a subset of outstanding paid. Everything is cut off at `asOf`. The DV check release time counts, so a check released at 2:00 PM is not received for a 10:00 AM cutoff the same day.
- **Balance snapshot (decision 2026-11-28):** `funds.authorized_amount`, `expected_cash_amount`, `reserved_amount`, `available_amount`, `outstanding_paid_amount`, `pending_replenishment_amount` and `balance_refreshed_at` cache the current balance. `FundBalanceService.refreshSnapshot` re-derives them under the fund row lock (`FundBalanceService.lockFund`: a Prisma write of the fund row held until commit; no advisory lock) inside every cash-moving transaction (`FundLifecycleSyncService.syncFund`). The list reads the cache; `GET :id/balance?asOf` and the count sheet always compute from documents. Never edit the cache directly.
- **Permissions:** `FUND:view|create|update`. Suspend and reactivate use `update`. The `GET options` endpoint only needs company access; consuming modules check their own permission.
- **Audit:** create, update (with old -> new values), suspend and reactivate go to the audit log (entity `Fund`).

## Endpoints (`/api/v1/maintenance/fund-maintenance`)

- `GET /`: list with statistics and permissions.
- `GET /options?classification&statuses&branchUnitId`: selectable funds, `ACTIVE` by default. Each option carries its fund account.
- `GET /:id/balance?asOf`: balance as of a cutoff (default now). Company access only, like the options. Fund records carry the balance snapshot fields.
- `GET /:id`, `GET /:id/audit-trail`.
- `POST /`, `PATCH /:id`, `PATCH /:id/status`.

## Tests

### Separate Cash Over and Cash Short accounts (2026-12-02)

- Fund Maintenance now saves `cashOverAccountId` (active company posting REVENUE account) and `cashShortAccountId` (active company posting EXPENSE account) independently. Both are optional, clearable and editable after funding. Both changes are audited.
- Existing overage assignments remain in the physical `cash_over_short_account_id` column, now mapped as `cashOverAccountId`. An unchanged legacy assignment is preserved even if its type is expense; newly assigned Cash Over accounts must be revenue. The deprecated request/response names `cashOverShortAccountId` / `cashOverShortAccount` remain aliases for Cash Over for existing API clients. An explicit new field takes precedence over the legacy input, including null.
- Migration `20261204110000_separate_fund_cash_short_account` adds the nullable Cash Short FK without changing existing assignments or historical journals. Deploy it before the updated backend.
- Overage recognition must credit Cash Over. When Cash Short is configured, shortage write-offs must debit it; existing funds without this setting retain manual write-off selection. The frontend prefills the corresponding JV account. Shortage recovery continues to credit the original write-off account selected by the user.
- Regression checks in the fund service spec assert separate persistence/response, type restrictions, independent clearing and preservation of unchanged legacy settings. Lifecycle specs cover the separate Cash Over credit and Cash Short debit rules.

- `fund-maintenance.service.spec.ts`: custodian type, status and company; inactive center; non-posting account; several funds per employee; locked fields after funding; suspend/reactivate.
- `services/fund-balance.service.spec.ts`: requirement §17.1 example, `asOf` cutoff before and after a replenishment receipt, unreceived funding.
- `services/fund-lifecycle-sync.service.spec.ts`: establishment and increase validation (duplicate, wrong status, payee, currency, account), activation on receipt, undo rules.
- `src/common/access/sidebar/module-system-sidebar-catalog.spec.ts`: `PCF`/`RFF` are numbering-only; `FUND` is in the Financial Maintenance sidebar.

## Lifecycle completion (confirmed 2026-11-28)

- Fund returns use OR/AR/CR Copy From Fund with `fundId` and `fundReturnPurpose` (`DECREASE` or `CLOSURE`). Amounts are net credits to the fund account and affect cash only when posted. One live closure return is allowed per fund.
- Count Sheet discrepancies use linked OR/AR/CR/JV documents (`pcfRfCountSheetId`). Posted fund-account effects adjust expected cash without rewriting the count. Draft/approval documents reserve settlement capacity; only posted documents mark a discrepancy settled. No automatic journal is generated.
- `POST /:id/turnover` uses an approved, settled TURNOVER count naming an active incoming employee. Pending funding, replenishment or returns, approved unreleased vouchers, stale counts and cash released after the count block turnover. The assignment changes atomically under the fund lock; historical snapshots and fund RC remain unchanged.
- `PATCH /:id/responsibility-center` validates an active company RC and requires an audited reason. Ordinary edits cannot change funded ownership.
- `PATCH /:id/status` initiates/cancels closure. FOR_CLOSURE rejects new spending but permits replenishment. `POST /:id/close` requires an approved settled closure count, no outstanding/reserved vouchers or pending payments, and zero expected cash. Remaining allocation plus net posted settlement adjustments must reconcile to zero. Permanent write-offs are allowed: return all actual remaining cash; a full write-off requires no zero-value receipt.
- Closing ends the custodian assignment and current allocation at `closedAt`. Historical cutoffs retain the allocation and all original cash movements. Reversing linked documents remains blocked if it would change a closed fund cash balance.
- `GET /:id/history?from&to&page&limit` returns cash movements, opening/running balances, pagination, custodian periods, count summaries and noncash audit events. Date filters apply to movements and events; assignments and count summaries remain available in their separate tabs. Page size defaults to 50, maximum 500.
- Cash release requires ACTIVE status; SUSPENDED, PENDING, FOR_CLOSURE and CLOSED funds are rejected after acquiring the fund lock.

Regression coverage: fund service/balance/lifecycle specs cover write-off/overage closure, historical balances, history pagination, lifecycle gates, and lock-before-read ordering. Real PostgreSQL concurrency and migration/UAT checks require a prepared database and are separate from mocked Jest checks.

Later counts include the net posted settlement baseline as a separate immutable snapshot (migration `20261129110000_count_settlement_baseline`); see the Count Sheet module documentation. This is required before counting for closure after an earlier permanent write-off.

## Existing Fund opening (decision 2026-12-01)

A Pending fund is set up through one of two paths. **New Fund** is unchanged: an establishment CV/DV, activated on receipt. **Existing Fund** is for a fund that already operated before setup: an approved opening records its position at a cutoff.

- **Records:** `fund_openings` (`FundOpening`: cutoff, allocation, actual cash, outstanding total, status `DRAFT`/`FOR_APPROVAL`/`APPROVED`/`DISAPPROVED`/`CANCELLED`, attachments, submit/approve/disapprove/cancel stamps) and `fund_opening_items` (`FundOpeningItem`: `APP_VOUCHER` or `EXTERNAL`, source identity, voucher date, supplier, historical gross/VAT/EWT/net evidence, remaining amount, attachments). Migration `20261202100000_fund_opening` is additive: no backfill and no inferred fund links. A partial unique index keeps one live (draft, submitted or approved) opening per fund. `transactionNo` is `${fundCode}-OPN${n}`.
- **Equation:** actual cash + Σ remaining amounts must equal the authorized allocation to the centavo (`Prisma.Decimal`) before submission and again on approval. No automatic shortage/overage and no checks-on-hand component; a fund holding checks at the cutoff needs a separately reviewed setup.
- **App vouchers:** a PCV/RF can be adopted only when it is APPROVED, released by the cutoff, not linked to a fund, of the fund's company/branch/currency/classification, not in another live opening, and has **no** live PCR/RFR line (its remaining amount is its full amount). Partly replenished app vouchers are rejected (decision 2026-12-01). Their expense was never booked (PCV/RF post no journal), so they keep ordinary replenishment accounting.
- **External vouchers:** expenses already booked and credited to the fund account. Reference, date ≤ cutoff, supplier and evidence are required; the reference is unique per company and classification. The remaining amount may not exceed the net paid amount (a valid zero is kept, never replaced by gross).
- **Exclusivity and locks:** opening save, submit, approval and cancel take the fund row lock first. An opening cannot be prepared while a live establishment CV/DV exists, and `validateFundSource` rejects an establishment while a live opening exists. Adopted voucher rows are locked (Prisma row write) and re-validated on approval.
- **Approval:** submit uses `resolveSubmissionApproval(..., 'FUND', allocation)`: FOR_APPROVAL when a rule applies (self-approval when the rule allows it), otherwise approved at once. Rules are configured on the Fund Maintenance (`FUND`) module in Approval Management (decision 2026-12-02; the separate `FOPN` module was removed). `FOPN` stays only as the approval transaction reference type; `getApprovalModuleScope` maps it to `FUND`. There is no direct "Approve Fund" path. The fund stays PENDING until approval.
- **Approval effect (`FundOpeningService.activate`, one transaction):** adopted vouchers get the fund link, `openingSource = APP_VOUCHER` and `fundOpeningId` (original release and history kept). Each external item becomes a PCV/RF with `openingSource = EXTERNAL`, status APPROVED, `releasedAt` = cutoff, amount = remaining, one line charged to the fund account with no VAT/EWT. The approved opening is fund funding at the cutoff in `FundBalanceService`, and `syncFund` activates the fund. No CV/DV, payment or journal is created.
- **Cutoff:** before the cutoff the opening has no effect. Opening vouchers count from `max(releasedAt, cutoff)` (`getFundSpendAt`), so historical spend is never subtracted from opening cash. A later PCV/RF release before the cutoff is rejected.
- **Cancel / correct:** draft and submitted openings can be cancelled; FOR_APPROVAL can be recalled. An approved opening can be cancelled (reason required) only while the fund has no later activity: other PCV/RF, PCR/RFR, CV/DV, count sheets, OR/CR/AR/JV, custodian turnover or closure. Cancelling soft-deletes the external vouchers, unlinks adopted ones, keeps history and returns the fund to PENDING. Correction = a new opening, approved again.
- **Locked vouchers:** PCV/RF status changes and undo release reject opening vouchers.
- **Endpoints:** `GET :id/opening`, `GET :id/opening/candidates`, `POST :id/opening` (`submit` optional), `PATCH :id/opening/status` (`SUBMIT`/`RECALL`/`CANCEL`).
- **Tests:** `services/fund-opening.service.spec.ts`, opening cases in `services/fund-balance.service.spec.ts` and `services/fund-lifecycle-sync.service.spec.ts`, `utils/fund-opening-settlement.util.spec.ts`. All mock Prisma; real PostgreSQL concurrency is not covered.

## Accounting method (decision 2026-12-01)

- `Fund.accountingMethod`: `IMPREST` (default) or `FLUCTUATING`. Fund Type and method are independent; all four combinations are supported. Migration `20261203100000_fund_accounting_method` is additive. Existing funds become `IMPREST`, which is verified: no code path wrote a PCV/RF journal before this change.
- **Selection and lock:** chosen on create. It can change only while the fund is `PENDING` with no live opening (DRAFT/FOR_APPROVAL/APPROVED) and no live establishment CV/DV (`FundLifecycleSyncService.hasLiveFundSetup`, checked under the fund row lock). It is rejected for any other status, server-side.
- **No conversion workflow.** A future conversion would need suspension, a count, settlement and a method snapshot; none of that is built.
- The fund's method decides Release Cash posting and how a replenishment is booked. See "Fund accounting method" in the Fund Vouchers documentation.
- **Not included:** a flexible fluctuating funding policy (allocation still changes only through Establishment/Increase payments and returns) and a Fund GL balance read. An opening's GL balance is not verified against the fund account; post the opening GL balance through the existing opening-balance process.
- **Tests:** accounting-method cases in `fund-maintenance.service.spec.ts`.
