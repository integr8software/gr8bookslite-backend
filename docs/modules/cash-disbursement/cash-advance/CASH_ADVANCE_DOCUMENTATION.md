# Cash Advance Backend Documentation

Cash Advance Type codes, default types, and CATM access are documented in `docs/modules/maintenance/cash-advance-type/CASH_ADVANCE_TYPE_DOCUMENTATION.md`.

Cash Advance (`CA`) records and approves employee funding requests. Linked payment and settlement documents provide the cash movement and posted journal evidence. The controller, request service, settlement service, and Copy From source service live in `src/books/cash-disbursement/cash-advance/`.

## Persistence and API

The Books Prisma schema at `prisma/books/models/accounting.prisma` defines the following relationships.

| Record | Storage and constraints |
| --- | --- |
| `CashAdvance` | One record per request and per **Advance Recipient** (decision 2026-11-18; there is no detail table). Company and transaction number are unique together. Stores branch, temporary number, dates, status, the Advance Recipient (`partyId`/`party*Snapshot`, the employee accountable for the funds), the Requestor (`requestorPartyId`/`requestor*Snapshot`), the Employee Advance account taken from the Cash Advance Type (records before 2026-11-23 also keep a Disbursement Type snapshot), responsibility center, particulars, currency and exchange rate, requested and optional approved amounts, release cancellation amount, and audit dates. The record ID identifies Copy From allocations and the approval amount row. |
| `CashVoucherDetail.cashAdvanceId` and `DisbursementVoucherDetail.cashAdvanceId` | Direct line link to the released Cash Advance (`onDelete: Restrict`, decision 2026-11-26; the former `*_source_allocations` tables are dropped). The line's `netPayableAmount` is the amount released. A line links at most one source (CHECK); a combined voucher has lines for several requests. `JournalVoucherDetail.cashAdvanceId` is the same link for liquidation lines (column only; JV services do not write it yet). |
| `CashAdvanceSettlementDocument` | Explicit links for `ADVANCE_RELEASE`, `REFUND`, and `REIMBURSEMENT`. Typed voucher/receipt foreign keys only (each unique; exactly one set, CHECK); `document_type`/`document_id` were dropped 2026-11-26 and the service derives the type from the set key (`withSettlementDocumentRef`). CA/purpose index. |
| `JournalVoucher` and journal entries | A liquidation JV references one or more CV/DV releases from the same CA. Its source details preserve every release; `cvId` and `dvId` retain the first source of each type for legacy callers. Settlement locates posted journal evidence through the document reference type and ID. |

JWT-protected version 1 API under `/cash-disbursement/cash-advance`. Paths below are relative to that controller. The backend owner is `src/books/cash-disbursement/cash-advance/`.

| Endpoint | Contract and owner |
| --- | --- |
| `GET /`, `GET /:id`, `POST /`, `PUT /:id` | List/detail and save via `cash-advance.service.ts` and `cash-advance.dto.ts`. Save sends one request: Requestor (`requestorCode`/`requestorName`), Advance Recipient (`partyCode`/`partyName`), `amount`, `particulars` and header fields; there are no item rows. Unknown recipient or requestor codes are rejected. List adds display and settlement fields from the settlement service. Draft updates retain the existing branch. |
| `POST /quick-entry` | Quick Entry uploader: `{ branchUnitId?, entries: CreateCashAdvanceDto[] }` (1-50 entries) creates one **draft** Cash Advance per entry, each with its own temporary number, in one transaction. Required per entry: Cash Advance Type, Requestor, Advance Recipient and a positive amount. Any failure rolls back every entry and the message is prefixed `Row N:` (1-based). Requires CA Create. Returns `{ transactionNos }`. |
| `PATCH /:id/status`, `POST /:id/submit-approval`, `DELETE /:id` | Lifecycle changes, submission, and deletion of eligible unposted drafts. Approval uses the configured workflow. Status mutation checks module Update or Cancel. Active CV/DV use can block source changes. |
| `GET /:id/approval-history`, `GET /:id/audit-trail`, `POST /:id/view` | Approval timeline, audit history, and access events. |
| `GET /copy-from/candidates` | `cash-advance-copy-source.service.ts` returns eligible Employee Advance rows for CV/DV, including availability and exact source IDs. |
| `GET /:id/settlement`, `GET /settlement/{candidates,voucher-source,receipt-source}` | `cash-advance-settlement.service.ts` exposes balances, readiness, permissions, documents, settlement candidates, and source resolution. |
| `POST /:id/settlement/{documents,cancel-release,close,reopen}` | Links a posted document, cancels unreleased commitment by positive amount, or reconciles lifecycle. Uses `cash-advance-liquidation.dto.ts`, CA Update/Cancel permissions, and a transaction with a per-CA advisory lock. |

Settlement access checks the active company, CA module action, and branch membership for branch-scoped users, with the service's reserved-role exception. Candidate creation also depends on the destination module's permissions. Review each CA CRUD handler and the global guards when changing authorization. The branch check in the settlement service does not by itself cover every CA operation.

## Request lifecycle and configuration

1. Create a draft with a temporary number. Submission requires a default account, an Advance Recipient with a nonzero amount, and policy checks. Final numbering and the write share a transaction, so a failed write rolls back allocation. Keep record IDs separate from transaction numbers, including custom prefixes and legacy detail references.
2. With an active approval workflow, submission enters `FOR_APPROVAL` and uses Approval Management. Without one it can become `POSTED` directly, displayed as approved/saved in the request flow. The persisted states are `DRAFT`, `FOR_APPROVAL`, `POSTED`, `DISAPPROVED`, `CANCELLED`, and `CLOSED`. The status table and extra workflow/usage guards live in `cash-advance.service.ts`. Draft deletion, return for correction, cancellation, and restoration have distinct conditions.

The CA list and detail response expose `hasActiveVoucherUsage` using the same active CV/DV source-reference conditions as the status-change guard. Draft, for-approval, and posted source vouchers block CA status changes and draft deletion; cancelled, disapproved, or deleted vouchers do not. The frontend hides blocked status actions, while the write endpoint still checks the current state because voucher use can change after a page loads.
3. When amount approval is enabled, `approval-management.service.ts` validates the row IDs, bounds each approval by the amount requested, and requires a positive approved total. Preserve requested values for history. Downstream release uses approved amounts when present. An approved CA can release in installments.
4. Finish effective release, liquidation, and any refund or reimbursement. Auto Close is enabled by default and closes a reconciled request after the last required posting or settlement change. With Auto Close off, use the manual settlement close action. Closed CAs leave the active employee limit calculation. A closed CA whose effective balances later fail to reconcile can reopen through the settlement endpoint.

### Settings, limits and permission (decision 2026-11-20)

Cash Advance owns its settings in `src/books/cash-disbursement/cash-advance/settings/`. `CashAdvanceSettingsService` defines the system defaults, validates each stored key, resolves effective values and saves them. `CashAdvanceSettingsController` serves the existing URLs under `system-administration/module-settings/cash-advance` with the former operation IDs, so generated clients keep their names. The shared `ModuleSettingsService` only lists subscribed modules and branches, persists the JSON layers (`module_settings`, one row per company/branch/module) and collects each module's effective settings through `registerContributor`. Cash Advance registers as `cashAdvance`, so `GET /system-administration/module-settings` keeps its response shape.

- **Precedence.** Per key: branch override → company configuration → system default. An invalid stored value falls back to the next layer. Nothing is persisted for defaults.
- **Saving.** Omitted fields keep their current effective value. Company saves write a complete row. Branch saves store only the keys that differ from the company, so later company changes still reach the branch; `DELETE .../cash-advance/branch-overrides/:branchUnitId` removes the override. `GET .../cash-advance?branchUnitId=` returns `effective`, `defaults`, `company` and a per-key `sources` list. Saves are audited (`ModuleSetting:CA`).
- **Removed settings.** `limitSource`, `allowPartyLimitOverride` and `allowConcurrentRequests` (never enforced) are gone; stored keys are ignored on read.
- **`overLimitSubmission`** ("Allow Cash Advance Submission Above Limit"): `BLOCK` (default, matching the previous enforcement) rejects submission above any applicable limit; `ALLOW_WITH_WARNING` submits it flagged for approval. Drafts are never blocked.
- **Permission.** Every Cash Advance settings endpoint, including employee limits, requires `CA_SETTINGS:update`. It is a second permission row under the existing CA module (`prisma/core/seeds/moduleCatalog.ts` `extraPermissions`). `CA:*` and `MS:*` do not grant it, and it grants no transaction access or module navigation: sidebar and entitlement checks use the module's primary permission (`getPrimaryModulePermission`). Admin and Super Admin keep the reserved-role bypass. Existing roles were not backfilled; run `pnpm db:seed:core` to create the permission row.

**Two independent running limits** apply to the accountable employee (Advance Recipient, `partyId`). Both are checked whenever configured, and each violation is reported with its own excess:

- **Employee limit** = `Party.cashAdvanceLimit`, else the company `defaultLimit`. Utilization counts the employee's active Cash Advances of every type.
- **Cash Advance Type limit** = the selected type's current `limit`. Utilization counts only that employee's active Cash Advances of the same `cashAdvanceTypeId`. A type without a limit has no type limit; `defaultLimit` never applies to types.
- **Utilization per Cash Advance**: FOR_APPROVAL counts the approved or requested amount; POSTED counts unreleased commitment plus unsettled released balance (`getLimitUsage`). DRAFT, DISAPPROVED, CANCELLED, CLOSED and deleted records do not count. Release moves commitment into released balance and liquidation, clearance and refunds reduce it, so nothing is counted twice. Amounts are converted to base currency with each document's exchange rate (2 dp).
- **Formulas.** `remaining = limit − utilized` (signed, stored); `available = max(0, remaining)`; `excess = min(requested, max(0, utilized + requested − limit))`. Null is "no limit", never zero; zero is a real limit. A request equal to the available balance passes.
- **When.** `services/cash-advance-limit.service.ts` evaluates on transitions to FOR_APPROVAL or POSTED (create, update and submit, resubmission, restore) inside the submission transaction, after `pg_advisory_xact_lock(7098, hashtext('ca-limit:<company>:<party>'))`. Two concurrent submissions for the same employee are serialised, so they cannot both use the same available balance. An edited draft is evaluated against its newly selected type. Pure rules are in `utils/cash-advance-limit.util.ts`.
- **Outcomes.** Under `BLOCK`, any exceeded limit returns 400 `CASH_ADVANCE_LIMIT_EXCEEDED`. Under `ALLOW_WITH_WARNING`, the submitter must send `overLimitAcknowledged` (otherwise `CASH_ADVANCE_LIMIT_ACKNOWLEDGEMENT_REQUIRED`), and an active Cash Advance approval rule is required (otherwise `CASH_ADVANCE_LIMIT_APPROVAL_REQUIRED`). Error bodies include `limitEvaluation`. When neither limit is configured and the employee has an active advance, the existing "needs a Cash Advance limit" rule still applies. Existing request policies (`BLOCK_ANY`, `BLOCK_OVERDUE`, `SPECIAL_APPROVAL`, `WITHIN_LIMIT`) apply unchanged alongside the limits.
- **Approval visibility.** The submission evaluation is stored in `CashAdvance.limitEvaluation` (migration `20261120090000_cash_advance_limit_evaluation`) and returned on list and detail records. Approving a flagged Cash Advance requires `limitExceptionAcknowledged` on the approve request; the acknowledgement is recorded in the approval audit metadata. Approval does not re-block: submitted requests already reserve utilization, and approval can only lower the amount.

Employee-specific validation identifies Party Name. Internal lookups retain party IDs and codes.

The employee-limit list returns only active employee Party records. List/save responses include employee code and a complete name assembled from individual name fields, falling back to the stored party name or code. Employee limits remain company-wide Party records. `settings/cash-advance-settings.service.spec.ts` covers defaults, layering, partial and invalid records, branch diff saves, reset, permissions and employee limits; `services/cash-advance-limit.service.spec.ts` and `utils/cash-advance-limit.util.spec.ts` cover both limits, policies, currency, request policies and lock ordering. These are mocked service tests rather than database or browser end-to-end coverage.

CA Types reference a company Term record for their Liquidation Term. Its period and date mode are read from that relation and snapshotted on each transaction, so later Term edits do not change existing CA due dates. CA Type creation, updates, and status changes record the acting user ID.

### Required type, hour-based liquidation, and due basis

- **Type is required.** Every Cash Advance save, including a draft, requires an active Cash Advance Type. Existing typeless drafts still load but must pick a type before they can be saved again.
- **Hour terms.** `TermDateMode.HOUR` is for Cash Advance liquidation only. HOUR terms count elapsed hours, not business hours. Credit-term consumers (AP, PO, DR, billing, BI, BS, SI, service invoice, Party default term) exclude HOUR terms, and the terms lookup omits them unless `includeHours=true` or `dateMode=HOUR`. The `20261117090100` migration seeds an active "48 Hours" term for each company that has terms.
- **Default.** A type without a term uses Module Settings `defaultLiquidationHours`, which defaults to 48. Older settings that stored only `defaultLiquidationDueDays` resolve to days Ã— 24.
- **Due basis.** `CashAdvanceType.dueDateBasis` is `CASH_RELEASE` (labelled Fund Release) or `ACTUAL_ARRIVAL` (Travel Arrival). Null inherits Module Settings `defaultDueDateBasis`. The basis is snapshotted.
  - **Fund Release:** `liquidationDueAt` stays null ("Awaiting release") until the first release CV/DV posts. `CashAdvanceSettlementService.stampReleaseDueDates` then sets `releasedAt` to the voucher posting time and `liquidationDueAt` to `releasedAt` plus the term. It runs on CV/DV direct-post create, on DV draft updates, through `validateLinkedSettlement` on status changes and final approval, and skips reimbursement and refund vouchers. It runs only while `releasedAt` is null, so later installments never move the due time.
  - **Travel Arrival:** the due time is provisional from `expectedEventDate`. `PUT /:id/event-date` accepts a date or an ISO date-time and recomputes the due time from the actual arrival.
- **Due columns.** `liquidationDueAt` (timestamptz) is the exact due instant. `liquidationDueDate` keeps its Manila calendar date for legacy readers and reports. The BLOCK_OVERDUE policy compares against `liquidationDueAt` when it is present.

### Default Disbursement Method

Labelled "Default Payment Method" before 2026-11-22. `CashAdvanceType.defaultPaymentTypeId` must be an active company Payment Type. Alternatively `defaultDisbursementMethod = 'CASH'` (migration `20261122090000_cash_advance_type_default_disbursement_method`) selects Cash, released through a Cash Voucher. Since 2026-11-26 Cash means the company's Payment Type classified `CASH` (active, lowest sort order); there is no hard-coded "Cash" name. The two are mutually exclusive: saving CASH clears `defaultPaymentTypeId`, saving a Payment Type or an explicit null clears CASH, and sending both is rejected. Omitting both keeps the stored values. Responses report a Cash default with the company's Cash Payment Type id and name (null when the company has none). Both values are snapshotted as `defaultPaymentTypeId` and `defaultDisbursementMethod`. The CA form prefills Payment Method from the type first, then from the employee's default payment type, and users can still change it. Clients that omit `dueDateBasis` or `defaultPaymentTypeId` keep the stored values.

### Cash Advance limit balances

`GET /cash-disbursement/cash-advance/employee-balances?partyCodes=&cashAdvanceTypeId=&branchUnitId=&excludeId=` returns, per employee and in base currency, `employee` and `type` balances (`limit`, `utilized`, signed `remaining`, `available`, `existingOverLimit`), `maximumAvailable` (lower `available` of the configured limits; null when neither is configured), `restrictingLimit` (`EMPLOYEE`, `TYPE` or `BOTH`), `overLimitSubmission` and `hasActiveAdvance`. Block and warning messages read "Submission blocked. The requested amount exceeds the Employee Limit by … and the Cash Advance Type Limit by …." and "Warning: This request exceeds … Submission is permitted under company policy and will be flagged for approval."

- It uses the same resolver as the submission check (`CashAdvanceLimitService.resolve`), without the lock.
- The CA form shows both balances and evaluates the current amount against them; the backend check on submit is final. The older party-lookup `availableCashAdvance` deducts full posted amounts and ignores type limits, so the CA form does not use it.

### Duplicate fund release guard

Over-release beyond the approved amount was already rejected. Now, any Employee Advance Copy From save of a CV/DV (draft included) checks the other active release documents for the same CA header: draft, for-approval, or posted CV/DV, matched by the line's `cashAdvanceId` or, for lines without one, by legacy reference row.

- **Conflict.** If any exist and this voucher has no stored confirmation, the save fails with HTTP 409 `code: CA_DUPLICATE_RELEASE`. The response lists the existing releases. `likelyDuplicate` is set when an existing release has the same amount and is unposted or was created today.
- **Confirming.** The client resends with `cashAdvanceReleaseConfirmation: { reason (10â€“500 chars), acknowledgedDocumentIds: ['CV:<id>', ...] }`. The acknowledged set must equal the current set of releases; otherwise the user is asked again.
- **Recording.** A confirmed save upserts `cash_advance_release_confirmations` (unique per document and CA) and writes an `INSTALLMENT_RELEASE_CONFIRMED` CA audit event. The settlement summary returns these as `releaseConfirmations`.
- **Editing.** Editing an already-confirmed voucher does not prompt again.
- **Copy From count.** Copy From candidates include `existingReleaseCount`.

Tests: `cash-advance-hour-liquidation.spec.ts` (hour math, basis, type required, release stamp, balance endpoint), the duplicate-release guard block in `copy-from/cash-advance-copy-source.service.spec.ts`, `cash-advance-type.service.spec.ts`, and the module-settings hours default. These are mocked unit tests; a database and browser cycle has not been run.

### Other inherited rules The Party liquidation term is removed from Party Maintenance and the database; historical CA snapshots remain. Existing event-based and optional-liquidation type rules remain in historical snapshots. Liquidation reminders and overdue alerts (decision 2026-12-07) are in-app only: `services/cash-advance-reminder.service.ts` runs a BullMQ job scheduler daily at 8:00 AM Manila (enabled by `CASH_ADVANCE_REMINDER_QUEUE_ENABLED=true` with Redis). For released `POSTED` Cash Advances with `liquidationDueAt`, it sends one reminder to the creator (`createdByUserId`) within `reminderDaysBefore` days of the due date, and one overdue alert to the approvers of active `CA` approval rules. It stamps `liquidationReminderSentAt` / `overdueAlertSentAt`, which are cleared whenever the due date is recalculated. Employee parties have no user link, so the employee is not notified. Email delivery is not implemented. Salary deduction waits for Payroll, and business-hours calculation waits for a future global Business Hours setting; both are persisted settings without active workflows. The settlement summary exposes `allowPartialReturns` and `allowExcessReimbursement` (type snapshot first, then live settings, via `cash-advance-settlement-policy.util.ts`), and reimbursement candidates are hidden when reimbursement is disabled.

### Check release gate (decision 2026-11-26)

A Cash Advance released or reimbursed through a Disbursement Voucher that issued checks moves forward only when **every** check on that DV is `RELEASED` or `CLEARED`; posting the DV is not enough. Until then the DV is not an effective release or settlement document (`releaseStatus` stays as before, liquidation from that DV is unavailable, auto-close waits) and the summary lists it in `awaitingCheckReleaseDocuments` (`type`, `documentId`, `number`, `documentDate`, `status`, and `amount` = this CA's share of the DV, since 2026-11-30). The frontend shows these DVs in the release step and subtracts their amount from the amount still available to release. The CA `releasedAt` (and a `CASH_RELEASE` due date) uses the release date and time of the last check released (check `released_at`/`cleared_at` are timestamps since 2026-11-28; the release dialog captures the time, Manila time). Every check status change calls `CashAdvanceSettlementService.onVoucherReleaseChanged(tx, user, 'DV', dvId)` (named `onDisbursementVoucherChecksChanged` until 2026-12-02), which stamps the release and runs auto-close. Undoing or cancelling a released check is blocked when the CA is Closed or a posted Journal Voucher already liquidates that DV. A DV with no check number (bank transfer, debit memo) is effective on posting, as before.

### Cash release gate (decision 2026-12-02)

A Cash Voucher works the same way as a DV with checks: posting it is not enough. It is an effective release or settlement document only when its cash is released (`cash_vouchers.released_at` set while the CV is `POSTED`/`CLOSED`; `isCashVoucherReleased` in `src/books/cash-disbursement/cash-voucher/utils/cash-voucher-cash-release.util.ts`). Until then it is listed in `awaitingCheckReleaseDocuments` with `type: 'CV'` (the field name is kept for compatibility), `documents[].awaitingCheckRelease` is true, and liquidation from it is unavailable. The CA `releasedAt` (and a `CASH_RELEASE` due date) uses the cash release date and time. The release is recorded with `PATCH /api/v1/cash-disbursement/cash-voucher/:id/cash-release` or in Cash and Check Release; each change calls `onVoucherReleaseChanged(tx, user, 'CV', cvId)`. Undoing a release is blocked when the CA is Closed or a posted Journal Voucher already liquidates that CV. Migration `20261205090000_cv_cash_release` marks the CVs already Posted or Closed as released at their posting time, so existing Cash Advances do not move back.

## Effective documents

```mermaid
flowchart LR
    A[Approved Cash Advance] --> B[Posted release CV or DV]
    B --> C[Posted liquidation JV]
    C --> D{Net employee payments compared with release}
    D -->|Equal| G[Close when reconciled]
    D -->|Lower| E[Posted refund AR, CR or OR]
    D -->|Higher| F[Posted reimbursement CV or DV from liquidation JV]
    E --> G
    F --> G
```

| Step | Source and posting requirements |
| --- | --- |
| Release | Copy **Employee Advance** into a Cash Voucher (CV) or Disbursement Voucher (DV). Post a debit to Employee Advance and credit cash or bank. Use the line's `cashAdvanceId` or the explicit settlement link. Combined vouchers count only the lines linked to each CA. |
| Liquidate | Copy the posted release into a JV with matching company, branch, currency, and rate. The JV must have a posted, balanced journal and usable employee advance/payable lines. Copied release details identify funding. Manual `JV` expense details record spending. A combined release whose journal totals cannot be attributed to one CA is excluded from automatic JV attribution. |
| Refund | For underspending, copy the CA into an enabled Acknowledgement, Collection, or Official Receipt (AR, CR, OR). The posted receipt debits cash or bank and credits the Cash Advance Type's current Advance Account (falling back to the account saved on the CA when the Type has none); the copied line's Collection Type is the Cash Advance Type name. Refund validation also accepts the CA's saved account, so refunds posted before a Type account change still count. Module Settings controls enabled types and whether multiple receipt types can be used on one CA. |
| Reimburse | For overspending, open the posted liquidation JV and create a reimbursement Cash Voucher (CV) or Disbursement Voucher (DV), according to the payment method. The posted reimbursement pays the employee payable; the Cash Advance closes when the remaining release commitment and balances reconcile. Its payment never increases Released. |

When an employee liquidates more than a partial release, the excess is Employee Payable. A posted liquidation JV with a matching Employee Payable credit permits reimbursement of that excess before the remaining release commitment is fulfilled. A later release remains available for its full unliquidated amount; the earlier payable does not consume that release. Reimbursement Copy From identifies the posted liquidation JV that credited Employee Payable, even when a newer liquidation JV exists.

Release and settlement amounts count only once. Draft and for-approval documents can reserve a source and appear in references. Effective amounts require a posted voucher and a posted journal with matching totals. Matching reference text alone is insufficient for release attribution. Settlement requires the Advance Recipient to be an employee party; every Cash Advance has exactly one recipient.

The settlement service identifies Employee Advance exclusively by the account saved on the Cash Advance. Cash Advance Type supplies that account when a draft is saved; client account fields and employee settings cannot override it. CV/DV releases resolve and validate the saved source account even if the underlying Disbursement Type has since been remapped. Approved transactions cannot be edited and later type changes do not reinterpret their accounts. It identifies Employee Payable through the employee's payable disbursement type and its expense chart account; when the employee has none, it uses the company-level Cash Advance setting `employeePayableAccountId` (branches cannot override it). The Journal Voucher lookup returns that fallback as `cashAdvanceEmployeePayableAccountId` so liquidation JVs credit the same account. A reimbursement candidate with no payable account anywhere is listed with `blockedReason` instead of being skipped, and reserving or linking it is rejected with the same message. It checks the employee party snapshot when attributing posted JV lines. Settlement documents must match company, branch, employee, currency, and exchange rate. Keep the release, refund, and reimbursement purposes distinct when copying, posting, or linking a document.

Final settlement requires the release commitment to be fulfilled by releases plus any cancelled remainder, qualifying posted liquidation for each effective release, and reconciled employee advance and payable lines. Reimbursement can precede final settlement when a posted JV supports the payable; refund and closing still require final settlement. A pending liquidation blocks new settlement. Closing also requires zero settlement balances, no pending release or settlement documents, and no unresolved historical release evidence. Keep status layers separate. `POSTED` is a stored CA status. `Over Liquidated`, `Under Liquidation`, and `Liquidated` are derived display statuses. `For Reimbursement`, `Partially Reimbursed`, and `Settled` describe the settlement state.

The backend checks Auto Close after a linked JV, refund, or reimbursement posts, a posted settlement document is linked, or the remaining release commitment is cancelled. Final approvals use the same check. It updates the request in the triggering Books transaction and records an automatic closure in the existing audit trail. Branch settings that omit Auto Close inherit the company value or the enabled default. Existing reconciled requests can still be closed manually.

Cash Advance Module Settings also stores `journalVoucherReleaseMode` per company or branch. `COMBINED` is the default and lets the JV Cash Advance picker copy all eligible releases into one JV. `SEPARATE` prompts for one release and rejects multi-release JV saves. Older branch settings that omit this field inherit the company value. Existing posted journals are not rewritten when the setting changes.

For each list row, `canManuallyClose` is true only when Auto Close is off for that request's branch, the posted request passes the settlement close checks, and the current user has CA Update permission. The list uses this flag for its Close Cash Advance action; the close endpoint rechecks eligibility when invoked.

## Amounts and accounting boundaries

### Linked accounting entries screen

`GET /:id/accounting-entries` returns document tabs and actual posted journal rows for linked releases, liquidations, reimbursements, and refunds. It discovers explicit settlement links and CV/DV lines linked by `cashAdvanceId` independently of settlement effectiveness, so a posted source with a missing journal remains visible for reconciliation. Liquidation discovery retains the existing foreign-key and legacy source-detail linkage rules.

The endpoint requires CA View, company access, and branch membership; each journal additionally requires its source module's View permission. Document and journal queries stay in the owning CA company and branch. It returns saved account snapshots, particulars, journal currency, and decimal-string row totals/absolute variance. No journal rows are returned for unposted/cancelled documents or unavailable/forbidden sources. Shared release vouchers and their liquidations expose the full journal with a shared-voucher indicator rather than allocating balancing lines. The frontend replaces Memorandum Entries with this read-only view. This endpoint does not change posting, settlement calculations, reports, or schema.

Regression coverage: `src/books/cash-disbursement/cash-advance/cash-advance-accounting-entries.spec.ts`; frontend display coverage: `gr8bookslite-frontend/scripts/test-cash-advance-accounting-entries.cjs`.

Settlement follows the actual employee funding recorded by balanced, posted liquidation JVs. In transaction currency, net employee spending is the net credit to Employee Advance plus the net credit to Employee Payable for the matching employee. Supplier withholding remains a separate tax liability. Gross expense metadata is used only for the gross and withholding display when it agrees with the posted journal. Legacy or mismatched metadata falls back to the posted employee amount for display.

| Amount | Calculation |
| --- | --- |
| Release commitment | Approved row amounts when amount approval is enabled, otherwise requested row amounts |
| Remaining release | Commitment less effective releases and cancelled unreleased commitment |
| Net liquidation | Posted employee advance clearance plus posted employee payable credits |
| Refund outstanding | Released less posted Employee Advance clearance and effective refunds |
| Reimbursement outstanding | Posted Employee Payable credits less effective reimbursements |
| Posted payable remaining | Posted employee payable credits less actual employee payable debits on effective reimbursements |
| Source amount still available to liquidate | The smaller of the source release remaining after its net liquidations and the CA advance outstanding, floored at zero |

Use decimal cents. Keep Employee Advance and Employee Payable as separate balances across multiple releases: after a PHP 1,000 release, PHP 1,200 liquidation, and PHP 200 reimbursement, a second PHP 1,000 release with PHP 500 liquidation leaves PHP 500 of Employee Advance to refund. The earlier reimbursement does not reduce that refund. Negative balances indicate an inconsistent historical settlement and block new settlement and closure. Pending liquidations block settlement. Pending refunds reserve the advance against further liquidation. Pending CV/DV or receipt documents reserve settlement without counting as paid. Reimbursement is excluded from the release total. Closing requires fulfilled release commitment, final posted liquidation, zero advance and payable balances, and no pending or unlinked documents.

### VAT and withholding

The JV uses configured VAT and EWT accounts and the selected treatment. For the existing 12% VAT-inclusive calculation, VAT is the gross amount less gross divided by 1.12, rounded per row. Inclusive EWT is deducted from the VAT-exclusive base at the configured rate. Employee funding is gross less EWT. With no EWT, employee funding equals gross. Gross Up treats the entered payment as the employee's actual supplier payment and increases the gross and withholding together. Preserve the existing tax engine and the per-row rounding when constructing journal lines.

Do not reimburse withheld tax a second time or add an unconfigured offset debit. For an employee who paid suppliers in full, use the treatment supported by the actual invoice and payment evidence. Do not silently change an already posted JV or remove withholding to force a requested reimbursement.

### PHP 5,500 gross regression

For PHP 5,000 released, PHP 5,500 gross expenses, PHP 589.28 Input VAT, and PHP 49.10 Inclusive EWT, actual employee payment is PHP 5,450.90. Reimbursement is **PHP 450.90**.

| Liquidation account | Debit | Credit |
| --- | ---: | ---: |
| Expenses | 4,910.72 | |
| Input VAT | 589.28 | |
| Employee Advance | | 5,000.00 |
| Due to Employees | | 450.90 |
| EWT Payable | | 49.10 |
| Total | 5,500.00 | 5,500.00 |

Copy the posted liquidation JV into a CV or reimbursement Check Voucher. Use one Employee Reimbursement row, the employee's configured Due to Employees account, Particulars matching the JV Remarks, and reference JV:<JVNo>. Debit Due to Employees for PHP 450.90 and credit the configured cash or selected bank account for the same amount. The reference table displays Journal Voucher with its View action. The picker, CA list, CA summary, and posted JV settlement actions use the same outstanding amount. Draft, submission, direct posting, edits, and final approval retain the payment limits and linkage checks.

For PHP 2,500 gross against PHP 2,000 released with PHP 31.25 EWT, the net liquidation is PHP 2,468.75 and reimbursement is PHP 468.75. Paying PHP 468.75 settles it completely. For PHP 5,000 gross against PHP 5,000 released with PHP 80.35 EWT, net liquidation is PHP 4,919.65 and the refund is PHP 80.35.

## Regression checks and verification limits

Run the backend Cash Advance, JV, CV/DV, receipts, approval and settings suites. The service and utility specs cover exact, under, over and partial settlement, decimal cents, approved release amounts, multiple liquidations, source reservations, withholding, reimbursement limits and closing. The approval spec checks that CV/DV and AR/CR/OR final approval cannot bypass settlement validation. Frontend computation checks can exercise existing helpers directly without restoring the removed JournalVoucherData.test.ts file.

These unit tests use mocked persistence. A real database and browser cycle must separately verify request approval, release, liquidation, refund or reimbursement, partial settlements and closure. Existing posted records are recalculated from their journal evidence, without a data migration or journal rewrite. A previously prepared gross reimbursement draft must be recopied or corrected to the net outstanding amount. Historical posted overpayments remain visible for reconciliation and cannot close automatically.

The CA attachment UI has no attachment persistence contract in the inspected write API and schema. This is independent of settlement computation.

Refund candidates include Remarks from the qualifying posted liquidation JV. AR, CR and OR use those Remarks in their Cash Advance Refund picker and copied receipt header/Particulars, with generated fallback wording only when the JV Remarks are blank. The CA remains the refund settlement reference. The settlement service's refund candidate regression covers all three receipt document types.

Refund candidates carry the employee advance account (`accountId`, code, title) and, for older Cash Advances, the Disbursement Type ID and name. AR/CR/OR Copy From uses that name as the optional Collection Type and keeps the account, amount, party, reference, and JV particulars. OR/CR/AR detail lines store their own `accountId` and code/title snapshots (migration `20261123150000_cash_advance_type_direct_account`), so a refund without a Collection Type keeps its account after save and reload; its `description` falls back to the account title. On CV/DV Cash Advance release and reimbursement lines a Disbursement Type is an optional label that does not change or need to match the line's saved account. Refund eligibility and posting rules are unchanged. The settlement candidate regression checks these fields for all three receipt types.

## Development account cutover

Migration `20261117160000_cash_advance_type_accounts_and_dev_cleanup` removes existing development Cash Advances and their identified linked documents, adds the type-owned Disbursement Type mapping, and drops employee advance mappings. Cleanup and existing-type backfill run only in SQL. See `docs/deployment/database/cash-advance-type-account-cutover.md` for the connection opt-in, rollback guards, preservation boundaries, and disposable-database regression command.


## Arrival timestamps and process source display (18 November 2026)

Books migration `20261118120000_cash_advance_event_timestamps` adds nullable `expectedEventAt` / `actualEventAt` TIMESTAMPTZ columns alongside the existing date columns. Existing rows are not backfilled with fabricated arrival times. New arrival-based submissions require an ISO expected timestamp with a timezone; drafts may remain incomplete. The status-submission route also validates arrival-based drafts. Existing approved date-only history remains readable. Expected timestamps provide the provisional hour deadline; actual-event updates persist the exact instant and recalculate the deadline. Calendar-based expected terms retain their existing date semantics.

`GET /api/v1/cash-disbursement/cash-advance/settlement/process-sources?documentType=CV|DV|JV|AR|CR|OR&documentId=<id>` returns `{ sources: [{ id, no, role }] }`. Roles are ADVANCE_RELEASE, LIQUIDATION, REFUND, or REIMBURSEMENT. It enforces active-company and module access, filters inaccessible CA branches, resolves multiple voucher allocations, and follows all combined-JV sources plus supported branch-scoped legacy JV voucher numbers. The existing singular voucher-source and receipt-source contracts are preserved.

The frontend uses this source list for saved document trackers and keeps copied unsaved source identity in its feature form state. No new source lookup reserves funds or changes posting/settlement eligibility. A shared document can be inspected one CA at a time without mixing its financial summaries.

Regressions: `cash-advance-process-sources.spec.ts` covers multiple CAs, purpose classification, combined JVs, legacy references, module/branch/company access, all refund receipt modules, and ordinary documents. `cash-advance-hour-liquidation.spec.ts` additionally covers exact expected/actual arrival time and incomplete draft handling. Existing CA service, settlement, and accounting-entry suites retain financial-policy coverage.
