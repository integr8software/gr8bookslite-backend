# Request for Payment (RFP)

Module code `RFP`. Source: `src/books/cash-disbursements/request-for-payment/`. Frontend guide: `gr8bookslite-frontend/packages/src/products/books/agents/cash-disbursements/request-for-payment/README.md`.

A Request for Payment asks for a payment and goes through approval. It posts nothing.

## Persistence and API

- Prisma models `RequestForPayment` and `RequestForPaymentDetail` are in `prisma/books/models/accounting.prisma`.
- Routes are under `/v1/cash-disbursements/request-for-payment`: list, copy-from candidates, get, approval history, audit trail, create, update, status, delete. The list accepts `sourceApvId` and `sourcePurchaseOrderId` to return only requests with a line copied from that document (2026-12-15).
- Detail lines keep the Copy From identity (`source_module`, `source_record_id`, `source_detail_id`) plus snapshots, protected by a check constraint and a unique source-line index (migration `20261027120000_request_for_payment_copy_sources`).

### 2026-11-25: line parity with Petty Cash Voucher

Decision confirmed by the user. Migration `prisma/books/migrations/20261125120000_request_for_payment_detail_tax_fields` adds the following to each detail line:
- supplier/payee: `party_id` and code/name snapshots
- disbursement type: `disbursement_type_id` (EXPENSE default account), `disbursement_account_id` and account code/title snapshots
- VAT: `vat_type_id`, `vat_percent`, `vat_amount`, `net_of_vat_amount`
- EWT: `atc_id`

It is additive only. RFP has no data yet, so there is no backfill.

`replaceDetails` calls `resolveDetailLine` for each line:
- **Supplier:** a manual line looks up the given party by ID or code, within the company. A copied line, or a line with no supplier, uses the header payee.
- **Disbursement type:** looked up by ID or name, type EXPENSE, within the company. Its expense account is stored as well.
- **VAT and EWT:** looked up with `resolveTaxId` (`src/common/utils/tax.util.ts`), taxes `INPUT VAT` and `EWT`. EWT is only looked up when the treatment is not None.
- **Rates:** read only from `Tax.taxRate`; the request DTO no longer accepts `atcPercent`. Without an EWT code the EWT rate is 0, and submission is blocked.

### 2026-11-25: payment flow, Cash classification and balances (confirmed by the user)

- **Cash is a Payment Type classification.** `PaymentTypeClassification.CASH` (migration `20261126090000_payment_type_cash_classification`). The default seed adds a "Cash" Payment Type, and `20261126090100_request_for_payment_payment_flow` creates one for every existing company and relinks "Cash" RFP and Cash Voucher rows. Nothing treats a Payment Type as cash because of its name. A Cash Voucher's Payment Type must be classified CASH and defaults to the company's CASH type (`cash-disbursements/cash-voucher/utils/payment-voucher-payment-type.util.ts`).
- **Payment Method is optional.** The name snapshot comes only from the Payment Type record.
- **Voucher rule** (`utils/request-for-payment-voucher-rules.util.ts`): no Payment Method → CV or DV; CASH → CV only; any other classification → DV only. Partial payment is always allowed: any number of vouchers may each pay part of a line until its balance is used up. Decision 2026-12-14 removed the Allow Partial Payments field and dropped `allow_partial_payments` (migration `20261214100000_drop_request_for_payment_allow_partial_payments`).
- **RFP as a payment source** (`copy-from/request-for-payment-copy-source.service.ts`, `GET voucher-sources/candidates`). Only APPROVED requests. CV/DV lines send the typed `requestForPaymentDetailId` and the backend saves it on the line (`cash_voucher_details` / `disbursement_voucher_details.request_for_payment_detail_id`, `ON DELETE RESTRICT`, decision 2026-11-26); the header gets `request_for_payment_id` as an origin link only. Validation takes an advisory lock (namespace 7095) per request.
- **Balance** (`utils/request-for-payment-balance.util.ts`): reserved = CV/DV lines linked by `requestForPaymentDetailId` (their `netPayableAmount`) in Draft, For Approval, Posted or Closed plus Petty Cash Voucher lines in Draft, For Approval, Saved or Closed; the voucher being saved is excluded. Paid = posted CV whose cash is released (decision 2026-12-02), posted DV whose checks are all released, and saved/closed PCV. `syncRequestForPaymentStatus` sets CLOSED when paid covers the request and APPROVED again when it no longer does; CV/DV/PCV call it on create, update and status change. Responses expose `allowedVoucherTypes`, `reservedAmount`, `paidAmount`, `balanceAmount` and line `availableAmount`.
- **APV balance fix.** `getAccountsPayableVoucherConsumedAmounts` (APV copy source) also counts RFP lines copied from the APV (request not Cancelled/Disapproved) and PCV lines copied from it. RFP `replaceDetails` and PCV saves reject amounts above the APV's remaining payable amount.
- An APPROVED request that vouchers already reserve cannot be cancelled or returned to For Approval.
- **Paying vouchers** (2026-12-01, requested by the user): single-record responses (get, create, update, status) return `vouchers` from `getRequestForPaymentVouchers` (`utils/request-for-payment-balance.util.ts`): each CV/DV/PCV that reserves the request, with `transactionNo`, `status`, the net payable of its copied lines, and `awaitingCheckRelease` (posted DV with checks not all released, `DisbursementVoucherCheckReleaseSelect`). The list endpoint omits it. Check release does not change the balance or CLOSED rule.

## Request lifecycle and configuration

- Draft → For Approval (or straight to Approved when no approval workflow is active) → Approved / Disapproved, with Return to Draft, Undo and Cancel. Only Draft can be edited.
- A request keeps its temporary number (`…TMP-…`) while it is Draft or For Approval. The official number is issued when it is approved (2026-12-21).
- `assertReady` runs for submitted statuses, including status changes. It checks: payee, date needed no earlier than document date, and at least one line with an amount (line particulars are optional since 30 November 2026, as in CV/DV). It also requires every line to have a Disbursement Type, and an EWT code when its EWT treatment is not None.

## Amounts and accounting boundaries

`utils/request-for-payment-amounts.util.ts` (`calculateRequestForPaymentLineAmounts`) mirrors the frontend preview shared with Petty Cash Voucher:
- **VAT:** the entered amount includes VAT at any rate above zero (net of VAT = gross / (1 + rate)). Zero-rated codes such as `V2` and `V6` have rate 0. EWT is taken on the net of VAT. The 12%-only rule and the code-digit rate bug were fixed on 2026-11-25 (frontend known issues K1).
- **Gross Up:** grosses the amount so that gross − EWT = entered amount. Gross Up at 100% EWT or more is rejected.
- **Totals:** each line stores `gross_amount`, `vat_amount`, `net_of_vat_amount`, `atc_amount` and `total_amount` (Net Amount Payable). Client-sent amounts are ignored or rejected. The header `amount` is the sum of `total_amount`, set after the lines are resolved.

Customized report data (`customized-reports.service.ts`, `mapRequestForPaymentData`) now includes supplier, disbursement type, gross, VAT, net of VAT, EWT and net payable per line. Its `totalAmount` is now the sum of Net Amount Payable; before this change it was the sum of entered amounts. `refType`/`refNumber` stay in the data so saved layouts keep working.

## Regression checks and verification limits

- `request-for-payment.service.spec.ts`: line amounts (12% Inclusive and Gross Up, 5%, 0%), EWT treatments, Disbursement Type and EWT Code required on submission, copied line uses the header payee, Copy From checks.
- `dto/request-for-payment-detail.dto.spec.ts`: new fields accepted; client VAT/EWT rates and amounts and source snapshots rejected.
- `src/books/general-journal/journal-voucher/dto/ewt-treatment.dto.spec.ts`: EWT treatment contract (unchanged).

The migration has not been applied, and no live API or database check has been run.

## RFP to CV/DV fixes (30 November 2026, confirmed by the user)
- Create and update only accept Draft, For Approval or Approved; any other requested status is rejected.
- `PATCH :id/status` rejects Disapproved. Disapproval comes only from the approval decision (approval-management).
- RFP status changes run in a transaction under the same advisory lock as CV/DV balance checks (`lockRequestForPayment`), so a cancel or reopen cannot race a voucher save.
- CV/DV re-check stored RFP lines on a header-only update and when a status change moves a Disapproved/Cancelled voucher back to a reserving status.
- The payee check falls back to payee codes when either side has no party id.
- The validated line amount is `netPayableAmount || debit`, the same value CV/DV store.
- Voucher candidates are filtered before paging, so `total` counts only payable requests.
- The status-change `reason` (max 500) is written to the audit event; `partyId` is limited to 40 characters like CV/DV.

## Payment Schedule for checks (26 December 2026, confirmed by the user)

- `requests_for_payment.payment_schedules` (JSONB) stores the scheduled checks. `disbursement_voucher_details.request_for_payment_schedule_id` names the row a voucher line pays. Migration: `20261226140000_request_for_payment_payment_schedule`.
- The schedule is kept only when the Payment Type is classified CHECK; any save with another Payment Type clears it.
- `assertReady` checks a schedule that has rows: unique rows, amounts above zero, due dates on or after the RFP Date, and a total equal to the net payable amount. Drafts skip these checks.
- `getNextRequestForPaymentSchedule` (`utils/request-for-payment-schedule.util.ts`) returns the earliest row vouchers have not fully taken. Linked amounts count against their own row, so a cancelled voucher frees that row. Overpayments and lines without a row are taken from the earliest rows.
- Request and voucher candidate responses expose it as `nextPaymentSchedule`. The RFP line balance and Closed rules are unchanged.
- A Disbursement Voucher may pay any amount within the RFP line balance. It is rejected when it names a schedule row of another request.
