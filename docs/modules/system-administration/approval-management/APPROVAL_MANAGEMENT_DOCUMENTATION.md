# Approval Management Documentation

## 1. Purpose

The **Approval Management** module provides the system-administration workflow for configuring approval rules and actioning pending approval transactions.

It has two user-facing areas:

- **Approval Rules** at `/system-administration/approval-management`, where administrators choose transaction modules, bind active approver setup records, define approval paths, and save active or inactive workflow rules.
- **Approval Transactions** at `/system-administration/approval-management/approval-transactions`, where approvers review pending transaction journal headers and approve or disapprove them.

The backend is the authority for tenant context, valid transaction modules, valid approver setup membership, rule matching, pending approver checks, and status synchronization back to the source transaction.

---

## 2. Architecture and File Layout

| Layer                    | Path                                                                                                                                                                 | Responsibility                                                                                                                                        |
| :----------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Backend module           | `src/books/system-administration/approval-management/approval-management.module.ts`                                                                                | Registers Prisma, auth/access dependencies, controller, service, and service export.                                                                  |
| Backend controller       | `src/books/system-administration/approval-management/approval-management.controller.ts`                                                                            | Exposes the versioned REST API under `/api/v1/system-administration/approval-management`.                                                             |
| Backend service          | `src/books/system-administration/approval-management/approval-management.service.ts`                                                                               | Resolves company context, validates workflow payloads, matches rules to pending journal headers, stores approval progress, and syncs source statuses. |
| Backend DTOs             | `src/books/system-administration/approval-management/dto/`                                                                                                         | Defines Swagger and validation contracts for workflow upsert, action remarks, and response payloads.                                                  |
| Backend mapper           | `src/books/system-administration/approval-management/mappers/approval-workflow.mapper.ts`                                                                          | Converts persisted approval rules and approver setup records into frontend workflow records.                                                          |
| Backend tests            | `src/books/system-administration/approval-management/approval-management.service.spec.ts`                                                                          | Covers rule matching and approval progress creation for pending journal headers.                                                                      |
| Frontend routes          | `gr8bookslite-frontend/app/(modules)/system-administration/approval-management/`                                                                                     | Next.js route entries for Approval Rules and Approval Transactions.                                                                                   |
| Frontend UI              | `gr8bookslite-frontend/app/src/ui/modules/approval-management/`                                                                                                      | Screens, side panels, editor, approver setup cards, transaction table, preview, and action dialogs.                                                   |
| Frontend hooks           | `gr8bookslite-frontend/app/src/hooks/modules/approval-management/`                                                                                                   | React Query orchestration for workflows, transaction list filters, mutations, and alert-tab state.                                                    |
| Frontend service         | `gr8bookslite-frontend/app/src/services/modules/approval-management/ApprovalManagementApi.ts`                                                                        | Calls the backend API and maps generated API records into frontend module types.                                                                      |
| Frontend validation/data | `gr8bookslite-frontend/app/src/validations/modules/system-administration/approval-management/` and `gr8bookslite-frontend/app/src/data/modules/approval-management/` | Owns client-side form constraints, default records, routing rule synchronization, table rows, and display formatting.                                 |

---

## 3. Backend API

**Base URL**: `/api/v1/system-administration/approval-management`  
**Authentication**: Bearer JWT through `JwtAuthGuard`  
**Swagger tag**: `Approval Management`

| Method  | Endpoint                                  | Purpose                                                                     | Rate limit |
| :------ | :---------------------------------------- | :-------------------------------------------------------------------------- | :--------- |
| `GET`   | `/modules`                                | Returns active transaction modules available for approval workflow setup.   | 120/min    |
| `GET`   | `/workflows`                              | Returns saved approval workflows for the active company.                    | 120/min    |
| `PUT`   | `/workflows/:moduleCode`                  | Replaces the approval rules for one module scope with the posted workflow.  | 30/min     |
| `PATCH` | `/workflows/:workflowId/inactivate`       | Sets every approval rule for the workflow module scope to `Inactive`.       | 30/min     |
| `GET`   | `/transactions`                           | Returns pending approval transactions derived from journal-entry headers.   | 120/min    |
| `GET`   | `/notifications`                          | Returns the current user's persisted approval outcome notifications, plus their `WORKSPACE_USER` notifications from any company. | 120/min    |
| `PATCH` | `/notifications/read-all`                | Marks all current-user approval outcome notifications as read.               | 30/min     |
| `PATCH` | `/notifications/:notificationId/read`    | Marks one current-user approval outcome notification as read.                | 60/min     |
| `POST`  | `/transactions/:transactionId/approve`    | Approves the pending transaction for the current user when they may act.    | 30/min     |
| `POST`  | `/transactions/:transactionId/disapprove` | Disapproves the pending transaction for the current user when they may act. | 30/min     |
| `POST`  | `/transactions/:transactionId/return-for-revision` | Returns the pending transaction to its editable draft state with a required reason. | 30/min |

All workflow and transaction endpoints require an active `AuthUser.companyId`. Without it, the service rejects the request with `An active company context is required.`

---

## 4. Persistence Model

Approval Management uses the following Prisma models:

| Model                         | Table                            | Role                                                                                                                                                            |
| :---------------------------- | :------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ApproverSetup`               | `approver_setups`                | Defines active approver setup records by company, module scope, type, level name, condition, and status. Approval rules point to these setup records.           |
| `ApproverSetupUser`           | `approver_setup_users`           | Stores users inside each approver setup and their sequence. Approval workflow saves may update this sequence to match the configured route order.               |
| `ApprovalRule`                | `approval_rules`                 | Stores one route/condition for a module workflow. Multiple rows with the same `companyId` and `moduleScope` represent one workflow with multiple routing rules. |
| `ApprovalTransaction`         | `approval_transactions`          | Stores durable approval progress for a real pending source transaction. It is unique by `companyId`, `moduleScope`, and synthetic `referenceNo`.                |
| `ApprovalTransactionApprover` | `approval_transaction_approvers` | Stores each approver's sequence, status, timestamp, and optional remarks for an approval progress row.                                                          |
| `UserNotification`            | `user_notifications`             | Stores approval outcome notifications for the source transaction creator, including read state and a source module/reference link.                             |
| `JournalEntryHeader`          | `journal_entry_header`           | Primary source of pending Approval Transactions. The list reads pending headers with `status = "For Approval"` and supported `referenceType` values.            |
| `PettyCashVoucher`            | `petty_cash_vouchers`            | Direct approval source for PCV, which intentionally has no journal-entry header.                                                                                |
| `PettyCashReplenishment`      | `petty_cash_replenishments`      | Direct approval source for PCR, which intentionally has no journal-entry header.                                                                                |
| `RevolvingFund`               | `revolving_funds`                | Direct approval source for RF, which intentionally has no journal-entry header.                                                                                 |
| `RevolvingFundReplenishment`  | `revolving_fund_replenishments`  | Direct approval source for RFR, which intentionally has no journal-entry header.                                                                                |
| `AdvanceToSupplier`           | `advances_to_suppliers`          | Direct approval source for ATS, which intentionally has no journal-entry header.                                                                                |
| `CashAdvance`                 | `cash_advances`                  | Direct approval source for CA (grouped by batch transaction number), which intentionally has no journal-entry header.                                           |

Important source-reference behavior:

- The Approval Transactions page is backed by real pending source transactions, not by seeded or placeholder approval progress alone. Most modules use `JournalEntryHeader`; PCV, PCR, RF, RFR, ATS, and CA are read directly from their respective tables (`PettyCashVoucher`, `PettyCashReplenishment`, `RevolvingFund`, `RevolvingFundReplenishment`, `AdvanceToSupplier`, `CashAdvance`) because they have no journal entries. CA records are grouped across line items by batch transaction number.
- `ApprovalTransaction.referenceNo` is an internal state key in the format `<referenceType>-<referenceId>`.
- The user-facing transaction reference falls back through source transaction numbers, `JournalEntryHeader.referenceNo`, and then `JE-<jeno>`.
- `JournalEntryHeader.referenceType` (or the direct module code) is treated as the approval module scope.

---

## 5. Workflow Rules

### Transaction Module Discovery

`GET /modules` returns active `Module` records whose `type` JSON array contains `transaction` or `Transaction`. The frontend uses this to render one editable workflow row per active transaction module. If a module has no saved rules yet, the frontend creates an unsaved default record locally until the user saves it.

### Workflow Upsert

`PUT /workflows/:moduleCode` replaces all existing approval rules for the current company and module scope:

1. The body `moduleCode` must match the URL `:moduleCode`.
2. The module code must exist as an active transaction module.
3. Every selected approver user must belong to the current company.
4. Any posted `sourceApproverSetupId` must exist for the same company and module scope.
5. Each routing rule's `stageSequences` must resolve to posted stages.
6. Each approval rule must use approvers from one approver setup.
7. Existing `ApprovalRule` rows for the company/module scope are deleted.
8. New `ApprovalRule` rows are created for the posted routing rules.

Approval history is kept when rules are deleted, either by this request or by deleting their approver setup. `approval_transactions.rule_id` becomes `NULL`, and the record keeps its approvers and its stored `rule_name`, `module_name`, and `is_sequential`. In inbox history, `ruleId` is then `deleted:<rule name>`, so the Rule filter still groups these records. Transactions that are still pending restart from the first approver under the new rule.

If no routing rules are supplied inside the service flow, the backend creates an `Otherwise` default route using all stages in sequence. The DTO currently requires at least one routing rule, so normal frontend saves always post at least one.

### Frontend Workflow Payload

The frontend posts this shape after converting string approver IDs and stage IDs into backend-friendly values:

```json
{
  "moduleCode": "APV",
  "moduleName": "Accounts Payable Voucher",
  "status": "Active",
  "description": "Finance approval path.",
  "stages": [
    {
      "sourceApproverSetupId": "39580d5f-27ae-47d0-a211-32da76557de6",
      "sequence": 1,
      "name": "Management Review",
      "requirement": "all",
      "approverIds": [22]
    }
  ],
  "routingRules": [
    {
      "sequence": 1,
      "name": "Otherwise",
      "basis": "default",
      "amountOperator": "greaterThan",
      "amountValue": "",
      "stageSequences": [1]
    }
  ]
}
```

Frontend stage records use IDs like `approval-stage-<approverSetupId>-<userId>`. Before saving, `ApprovalManagementApi.ts` extracts `sourceApproverSetupId`, converts approver IDs to numbers, and converts routing rule `stageIds` into stage sequence numbers.

### Rule Types and Ordering

Approval rules use `ruleType` values:

- `default`: used as the Otherwise route when no amount condition matches.
- `amount`: used for amount-threshold routes.

Amount rules support:

- `greaterThan`
- `greaterThanOrEqual`
- `lessThan`
- `lessThanOrEqual`

When evaluating a transaction, the service first sorts amount rules by route/condition number parsed from names like `Condition 1` or `Route 2`. It selects the first amount rule whose amount comparison matches. If none match, it uses the first default rule. If no rule or approval path exists, the transaction is not returned in the approval list.

Amount rules and routes using a `Level-based` approver setup are sequential. Default routes using `No condition` or `Temporary` setups retain non-sequential action permissions.

---

## 6. Approval Transactions

### Pending List Flow

`GET /transactions` performs this flow:

1. Load current-company journal headers where:
   - `referenceType` is one of the supported approval source scopes.
   - `status` is `For Approval`.
2. Load current-company PCV, PCR, RF, RFR, ATS, and CA records with `status = FOR_APPROVAL` directly from their respective source tables (`PettyCashVoucher`, `PettyCashReplenishment`, `RevolvingFund`, `RevolvingFundReplenishment`, `AdvanceToSupplier`, `CashAdvance`). For Cash Advance, rows are grouped by batch transaction number, summing amounts across batch lines.
3. Load active approval rules for all discovered source module scopes.
4. If a module has no active `ApprovalRule`, create a default active rule from the earliest active `ApproverSetup` for the scope when one exists.
5. Resolve APV source amounts separately from `AccountsPayableVoucher.amount`; journal-backed non-APV modules use `JournalEntryHeader.totalDebit`, PCV, PCR, RF, RFR, and ATS use their persisted calculated `amount`, and CA uses the batch sum of line item amounts.
6. Resolve source transaction numbers for APV and JV display references when available; PCV, PCR, RF, and RFR use their own `transactionNo`, ATS uses `transNo`, and CA uses the batch transaction number.
7. Build an approval context by matching the active rule and approval path.
8. Create or refresh durable `ApprovalTransaction` and `ApprovalTransactionApprover` progress rows.
9. Map valid contexts, then return only records the current user can act on from `GET /transactions` (used by personal alerts). For `GET /transactions/inbox`, ordinary users receive their currently actionable pending records plus completed transactions where they recorded a decision. Active company admins and super admins receive all current-company pending and completed records for monitoring; `canMonitorAll` identifies that view. Monitoring does not grant action rights.

`ApprovalTransaction` progress is reset when the selected rule changes, when the saved progress is terminal, or when the approver path no longer matches the active rule path.

The configured approval path defines the order. Sequential amount and level-based routes expose a pending record to the next approver only after earlier stages approve. Non-level default routes retain non-sequential action behavior, so multiple eligible approvers may see the same pending record. There is no separate auditor role in the current access model; monitoring is reserved for active company admins and super admins.

### Transaction Response Shape

The frontend expects each transaction to match `ApprovalTransactionResponseDto`:

```json
{
  "id": "900",
  "moduleScope": "JV",
  "moduleName": "Journal Voucher",
  "referenceNo": "JV-0005",
  "referenceId": "5",
  "remarks": "Monthly service billing",
  "ruleId": "rule-condition-2",
  "ruleName": "Condition 2",
  "amount": "1500",
  "status": "For Approval",
  "requestedAt": "2026-09-04T08:00:00.000Z",
  "canUpdateStatus": true,
  "isSequential": true,
  "blockerName": null,
  "currentApproverId": 22,
  "approvers": [
    {
      "userId": 22,
      "name": "Mara Santos",
      "sequence": 1,
      "status": "Pending",
      "approvedAt": null,
      "remarks": null
    }
  ]
}
```

Current implementation detail: journal-backed response IDs are the `JournalEntryHeader.id` string. Direct PCV, PCR, RF, RFR, ATS, and CA response IDs use `PCV:<id>`, `PCR:<id>`, `RF:<id>`, `RFR:<id>`, `ATS:<id>`, and `CA:<id>` so the action endpoints can resolve the correct source without creating a journal entry.

### Approve and Disapprove Flow

Action endpoints:

- `POST /transactions/:transactionId/approve`
- `POST /transactions/:transactionId/disapprove`

Payload:

```json
{
  "remarks": "Reviewed and approved."
}
```

`remarks` is optional, trimmed, normalized to `null` when blank, and limited to 500 characters.

For both actions, the service:

1. Parses `transactionId` as either a journal header id or the direct-source form `PCV:<id>` / `PCR:<id>` / `RF:<id>` / `RFR:<id>` / `ATS:<id>` / `CA:<id>`.
2. Loads the current-company `JournalEntryHeader`, or loads `PettyCashVoucher` / `PettyCashReplenishment` / `RevolvingFund` / `RevolvingFundReplenishment` / `AdvanceToSupplier` / `CashAdvance` directly for direct sources. For Cash Advance, the batch transaction number is resolved from the line row and all batch lines are included.
3. Rejects records that are no longer `For Approval`.
4. Rejects unsupported `referenceType` values.
5. Rebuilds the approval context from the active workflow.
6. Rejects users who are not pending approvers.
7. For sequential rules, rejects users when an earlier approver is still pending.
8. Updates the user's `ApprovalTransactionApprover` row in a Prisma transaction.

Approve-specific behavior:

- Marks the current approver `Approved`.
- Keeps the approval transaction `For Approval` until all approvers are approved.
- When the final approver acts, marks progress `Approved`, syncs the source transaction to its posted/approved terminal status (updating all batch lines for `CA`), and sets the journal header status to `Posted` (for journal-backed transactions). Direct modules (`PCV`, `PCR`, `RF`, `RFR`, `ATS`, `CA`) do not update or create journal headers.

Disapprove-specific behavior:

- Marks the current approver `Disapproved`.
- Marks progress `Disapproved`.
- Syncs the source transaction to its disapproved status (updating all batch lines for `CA`).
- Sets the journal header status to `Disapproved` (for journal-backed transactions). Direct modules (`PCV`, `PCR`, `RF`, `RFR`, `ATS`, `CA`) do not update or create journal headers.

Return-for-revision behavior:

- Requires a non-empty reason of at most 500 characters and applies the same current-company, pending-approver, and sequential-approval checks as approve and disapprove.
- Marks the acting approver `Returned for Revision` and the approval progress `Draft`; the approval history and source audit trail record the reason.
- Returns the source transaction to its module-specific editable draft state and clears approval/disapproval posting metadata. Cash Advance also records `returnedForCorrectionAt` and clears its approved amount.
- Returns journal-backed headers to `Draft` so they leave the pending inbox. Billing headers use `Returned for Revision` because the pending-list query also includes ordinary Billing drafts.
- On resubmission, existing approval progress in `Draft` is reset to the current active workflow and approver path.
- Direct modules (`PCV`, `PCR`, `RF`, `RFR`, `ATS`, `CA`) update their source record without creating or updating a journal header.

Requester notifications:

- Creates an in-app notification for the source transaction creator when approval is complete, the request is disapproved, or it is returned for revision.
- Includes the transaction reference and action remarks when present. Notifications are persisted in the active company and support individual and bulk read actions.
- Notifications are shown in the application bell and link back to the source transaction when that module has a view route.

---

## 7. Supported Source Transactions

The current service supports these journal-backed and direct source modules:

| Reference type | Source module                  | Approved transition                                                    | Disapproved transition                                                                                    |
| :------------- | :----------------------------- | :--------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------- |
| `APV`          | Accounts Payable Voucher       | `AccountsPayableVoucherStatus.POSTED` with `closedAt`/`closedByUserId` | `AccountsPayableVoucherStatus.DISAPPROVED` with approval/closed fields cleared and disapproval fields set |
| `CV`           | Cash Voucher                   | `CashVoucherStatus.POSTED`                                             | `CashVoucherStatus.DISAPPROVED`                                                                           |
| `DV`           | Disbursement Voucher           | `DisbursementVoucherStatus.POSTED`                                     | `DisbursementVoucherStatus.DISAPPROVED`                                                                   |
| `PCV`          | Petty Cash Voucher             | `PettyCashVoucherStatus.SAVED` without creating a journal entry        | `PettyCashVoucherStatus.DISAPPROVED` without creating a journal entry                                     |
| `PCR`          | Petty Cash Replenishment       | `PettyCashReplenishmentStatus.POSTED` without creating a journal entry | `PettyCashReplenishmentStatus.DISAPPROVED` without creating a journal entry                              |
| `RF`           | Revolving Fund                 | `RevolvingFundStatus.POSTED` without creating a journal entry          | `RevolvingFundStatus.DISAPPROVED` without creating a journal entry                                        |
| `RFR`          | Revolving Fund Replenishment   | `RevolvingFundReplenishmentStatus.POSTED` without creating a journal entry | `RevolvingFundReplenishmentStatus.DISAPPROVED` without creating a journal entry                           |
| `ATS`          | Advances to Suppliers          | `AdvanceToSupplierStatus.POSTED` without creating a journal entry      | `AdvanceToSupplierStatus.DISAPPROVED` without creating a journal entry                                    |
| `CA`           | Cash Advance                   | `CashAdvanceStatus.POSTED` across batch lines without creating a journal entry | `CashAdvanceStatus.DISAPPROVED` across batch lines without creating a journal entry             |
| `JV`           | Journal Voucher                | `JournalVoucherStatus.POSTED`                                          | `JournalVoucherStatus.DISAPPROVED`                                                                        |
| `SI`           | Service Invoice                | `ServiceInvoiceStatus.POSTED`                                          | `ServiceInvoiceStatus.DISAPPROVED`                                                                        |
| `OR`           | Official Receipt               | `OfficialReceiptStatus.POSTED`                                         | `OfficialReceiptStatus.DISAPPROVED`                                                                       |
| `CR`           | Collection Receipt             | `CollectionReceiptStatus.POSTED`                                       | `CollectionReceiptStatus.DISAPPROVED`                                                                     |
| `BD`           | Bank Deposit                   | `BankDepositStatus.POSTED` after source receipt revalidation          | `BankDepositStatus.DISAPPROVED`; source receipts released                                                 |
| `AR`           | Acknowledgement Receipt        | `AcknowledgementReceiptStatus.POSTED`                                  | `AcknowledgementReceiptStatus.DISAPPROVED`                                                                |
| `PVR`          | Provisional Receipt            | `ProvisionalReceiptStatus.POSTED`                                      | `ProvisionalReceiptStatus.DISAPPROVED`                                                                    |
| `BI`           | Billing Invoice                | `BillingInvoiceStatus.POSTED`                                          | `BillingInvoiceStatus.DISAPPROVED`                                                                        |
| `BILL`         | Billing                        | `BillingStatus.POSTED`                                                 | `BillingStatus.DISAPPROVED`                                                                               |
| `BS`           | Billing Statement              | `BillingStatementStatus.POSTED`                                        | `BillingStatementStatus.DISAPPROVED`                                                                      |

Every source update is scoped by `companyId` and `referenceId`. If no source row is updated, the service throws `Source transaction not found.`

Cash Voucher, Disbursement Voucher, Petty Cash Voucher, Petty Cash Replenishment, Revolving Fund, Revolving Fund Replenishment, Advances to Suppliers, and Cash Advance have an approval-aware save rule: when the frontend submits `FOR_APPROVAL`, the backend keeps the record `FOR_APPROVAL` only if the module has an active approval workflow with an active approver setup and at least one approver. If no such workflow exists, the backend saves the record as `POSTED`. CV and DV synchronize their journal entry header; PCV, PCR, RF, RFR, ATS, and CA do not create one.

Bank Deposit submission checks the applicable `BD` approval path. With approvers, it creates a pending `BD` journal and enters `FOR_APPROVAL`; otherwise it posts the deposit and journal. Final approval revalidates the source receipts before posting.

---

## 8. Frontend Behavior Contract

### Approval Rules Page

The Approval Rules page:

- Fetches modules from `GET /modules`.
- Fetches saved workflows from `GET /workflows`.
- Fetches approver setup records from the user-management approver setup API.
- Filters visible approver setup records by selected approver type, active status, and matching module scope/module name.
- Creates local unsaved workflow records for active transaction modules with no persisted rules.
- Syncs stages directly from selected active approver setup users.
- Uses up to five approval stages and up to five amount conditions.
- Saves through `PUT /workflows/:moduleCode`.
- Inactivates through `PATCH /workflows/:workflowId/inactivate`.

Frontend validation currently enforces:

- Module is selected.
- Stage count is 1 through 5.
- Stage count matches actual stages.
- Each stage has a level name and at least one approver.
- Routing rules exist and reference existing stages.
- Amount conditions have positive amounts.
- Amount-condition thresholds descend by configured rule order.
- Active duplicate workflows for the same module are blocked on the client.
- Description is at most 180 characters.

### Approval Transactions Page

The Approval Transactions page:

- Fetches transactions from `GET /transactions`.
- Fetches module names from `GET /modules`.
- Filters rows by module, rule, approver, and free-text query.
- Displays amount in `en-PH` PHP currency format.
- Displays status as `Done`, `Waiting for <approver>`, or `Waiting for anyone`.
- Enables Approve/Disapprove actions only when `canUpdateStatus` is true and the row is not done.
- Sends action remarks through the generated approval-management mutation functions.
- Updates the cached transaction row returned by the action endpoint.

Backend changes must preserve this response contract unless the generated API, frontend wrapper, types, hooks, and UI are updated in the same change.

---

## 9. Development Guidelines

- Keep source-of-truth validation in the backend. Frontend workflow validation is only a UX aid.
- Do not show or action approvals outside the active company context.
- Do not build Approval Transactions from placeholder approval progress rows. The list source is real pending journal headers plus explicitly supported direct sources such as PCV, PCR, RF, RFR, ATS, and CA.
- When adding a new supported source module, update:
  - `SupportedApprovalSourceScopes`
  - source amount/reference resolver when generic `totalDebit` is insufficient
  - approved and disapproved source status mapping
  - source update delegate in `updateSourceTransaction`
  - tests for list mapping and terminal status synchronization
- If changing DTOs, regenerate backend OpenAPI before regenerating the frontend Orval client.
- If changing only documentation, no frontend lint/build is required.

---

## 10. Verification Checklist

For backend changes, cover the relevant items:

- `GET /modules` returns only active transaction modules.
- `PUT /workflows/:moduleCode` rejects mismatched module codes.
- Workflow saves reject approvers outside the active company.
- Workflow saves reject stale or cross-module `sourceApproverSetupId` values.
- `GET /workflows` groups multiple `ApprovalRule` rows into one workflow per module scope.
- `GET /transactions` returns only current-company `JournalEntryHeader.status = "For Approval"` rows with supported source scopes.
- `GET /transactions` also returns current-company PCV, PCR, RF, RFR, ATS, and CA rows with `status = FOR_APPROVAL` without requiring a journal entry.
- APV approval amounts use `AccountsPayableVoucher.amount`.
- Journal-backed non-APV approval amounts use `JournalEntryHeader.totalDebit`; PCV, PCR, RF, RFR, and ATS use their persisted calculated `amount`, and CA uses the batch sum of line item amounts.
- Amount-condition rule matching uses the expected route order.
- Sequential approval blocks later approvers.
- Non-pending and non-approver users cannot approve or disapprove.
- Final approval updates approval progress, source transaction status, and journal header status together (where journal headers exist). Direct modules (`PCV`, `PCR`, `RF`, `RFR`, `ATS`, `CA`) update source rows without touching journal headers.
- Disapproval updates approval progress, source transaction status, and journal header status together (where journal headers exist).
- Completed transactions no longer appear in the pending list.

## DV, CV and RFP approval (2026-12-21)

- When an approval rule applies, a saved Disbursement Voucher, Cash Voucher or Request for Payment stays For Approval until someone approves it in Approval Management. The frontend does not record the saving user's own approval for these three, even when that user is the approver.
- They keep their temporary number while For Approval. `syncApprovedSourceTransaction` issues the official number on the final approval and clears `temporaryTransactionNo`. A record that already has an official number keeps it when it is approved again.
- Without an active approval rule they are posted (DV, CV) or approved (RFP) on save and get the official number at once.
- Other modules still record the saving user's own approval after the save (`canSelfApprove`).

## Approve now or later for the sole or last approver (2026-12-22)

- Applies to Disbursement Voucher, Cash Voucher, Official Receipt, Collection Receipt, Acknowledgement Receipt and Journal Voucher. It changes the 2026-12-21 rule above for DV and CV.
- When `GET submission-preview` returns `completesOnSave` (the saving user is the only remaining approver), the save confirmation has two buttons. **Save and Approve** saves the document and then records the user's approval through `POST transactions/:id/approve`, so it posts. **Save** (or **Submit for Approval**) leaves it For Approval for later approval in Approval Management.
- An intermediate approver who is not the last one sees no choice. DV and CV still wait in Approval Management. JV still records that approval after the save.
- No backend change: the frontend uses the existing preview and approve endpoints. Workflow-step saves (tracker clicks) keep a single Save.

## Approver eligibility (2026-12-22)

- The Approver Setup user list (`GET approver-setups/users`) returns only active company members who can open Approval Management: company admins, or members whose roles and overrides grant any action on the `AM` permission. This is the same rule that shows Approval Management in the sidebar.
- Creating or updating an approver setup rejects a user without that access (`Approver user ids have no access to Approval Management: …`). An existing setup that already holds such a user is not changed, but it cannot be saved until that user is removed or given access.

## Approver transaction-module access (2026-12-29)

- An approver must also have access to the setup's transaction module (`moduleScope`): any action on a permission of that module, through the company role, a branch role, or overrides. Company admins remain eligible.
- `GET approver-setups/users?moduleCode=<code>` lists only users who pass both checks. Without `moduleCode` it returns the Approval Management list as before.
- Creating or updating a setup rejects such a user (`Approver user ids have no access to module <code>: …`). The Approval Management check runs first.
- Frontend: the Approver Setup drawer loads one list per selected module scope and shows only users present in all of them. The import dialog still checks against the Approval Management list, and the backend rejects rows whose approvers lack module access.

## Approver access lost after setup (2026-12-29)

- Removing a role or override does not change saved setups. The approver stays on the setup and in the approval path of pending transactions.
- Approve, disapprove and return for revision re-check the acting approver on each request, using the permissions the access guard resolves for that request. A non-admin without Approval Management or any permission of the transaction's module gets `403 You no longer have access to approve <scope> transactions…`. Company admins and super admins are exempt.
- If a scope matches no module (legacy data), only Approval Management is checked.
- `GET approver-setups` returns `approversWithoutAccess` (user ids) per setup. The Approver Setup list shows a "No access" badge naming them. An admin fixes it by restoring the role or by editing the setup. Editing changes the approval path, which resets pending approvals for that setup's transactions.
- Transactions waiting on such an approver (sequential or All approvers) stay pending until the setup or the role is fixed. Approvers are not skipped automatically.
