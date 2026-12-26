# Post-Dated Check Registry

## Scope

`PDCW` records custody of customer post-dated checks for one company branch. A `Lodgment` receives checks. A `Release` hands whole checks back to the same customer. `Posted` means the custody record is confirmed. The module creates no journal and does not change invoice balances, receipts, deposits, reconciliation, or supplier checks. `referenceNo` is optional text and is not linked to an invoice.

The backend module is `src/books/cash-receipts/post-dated-check/`. The models are in `prisma/books/models/accounting.prisma`, and the migrations are `20261223120000_post_dated_check`, `20261223150000_post_dated_check_party_fk_and_temporary_number`, and `20261226120000_post_dated_check_attachments`.

## Rules

- **Customer:** a lodgment needs an active, verified `CUSTOMER` party of the company when a draft is saved and when it is submitted. A release can go to a customer who is no longer active, so their checks can still be handed back. The code and name are stored as snapshots.
- **Amounts:** must be positive with at most two decimals. The server computes the total with decimals. The registry total cannot exceed 35,000,000,000,000. JSON numbers are doubles, which cannot hold most cents exactly. Below 2^45 (about 35.18 trillion) they are at most 1/256 apart, so every cent value stays distinct and `Math.round(amount * 100)` returns the exact cents.
- **Check numbers:** outer spaces are trimmed; leading zeros and punctuation are kept. Comparisons ignore letter case and repeated spaces.
- **Duplicates in one lodgment:** the same check number is rejected regardless of bank.
- **Duplicates across registries:** the same customer, bank, and check number cannot be active twice in a company, including in another branch.
- **Release source:** must be a line of a posted lodgment with the same company, branch, and customer, and not held by another active release. The server copies the check details from that line.
- **Numbering:** follows the `PDCW` Transaction Number Setup. Every new draft gets a temporary number in `temporary_id`. In Auto mode, `registry_no` holds that temporary number until the registry is posted, directly or by final approval; the final number is issued then. In Manual mode, `registry_no` holds the typed number, which can change while the registry is a draft. A number that is already final is never replaced, including on drafts saved before temporary numbers existed (`temporary_id` is null). Transaction Number Setup checks a new starting number and a reset against existing registries.
- **Relodgment:** once a release is posted, the same check can be lodged again. This creates a new line in a new lodgment; the original lodgment line stays released.
- **Attachments:** files are stored as JSON with base64 content in `attachments` on the registry. Saving a draft without `attachments` keeps the stored files; sending `[]` removes them. Only opening, saving, submitting, and cancelling a registry return them. The list, monitoring, approval history, audit trail, Approval Management, and the checks before posting do not load them. Requests to this module can be up to 15 MB, which fits the form's limit of 10 MB of files per registry.
- **Audit:** the audit entity type and module are `Post Dated Check`, matching the module catalog.

## Branch access

A user can reach only registries of branches assigned to them. Company access scope and reserved roles (super admin, company admin) cover every branch. The registry API and Approval Management share this rule through `utils/post-dated-check-access.ts`.

In Approval Management, being an assigned approver is not enough: the approver must also have access to the registry's branch. Pending and completed `PDCW` items from other branches are left out of the inbox. Approve, disapprove, return, transaction history, and audit trail requests for them receive HTTP 403 before any approval progress is created or any log is read. If no approver on the path has access to the branch, the registry stays `For Approval` until the workflow or branch access is corrected.

## Reservations

Two nullable unique keys on `post_dated_check_details` enforce reservations in the database.

| Key | Set | Cleared |
| --- | --- | --- |
| `active_check_key` (per company) | A lodgment is saved | The lodgment is cancelled or disapproved, or a release of the check is posted |
| `active_source_detail_id` | A release is saved | The release is cancelled or disapproved |

A posted release keeps `active_source_detail_id`, so the same lodgment line cannot be released twice. `source_detail_id` is kept in every status as history. A registry returned for revision becomes a draft and keeps its reservations.

Edit, submit, and cancel lock the draft row first. The losing request in a race receives HTTP 409, or 400 if the registry had already left Draft when it was read.

## Approval

Submission posts directly when no active `PDCW` rule matches the total. Otherwise the registry becomes `For Approval`, and only Approval Management can approve, disapprove, or return it. After a submission for approval is saved, the API sends the `approvals.changed` signal, so the approvers' pending list refreshes. Decisions lock the registry row and read the approver path again, so simultaneous approvals complete correctly. Final approval rechecks the reservations and sources before posting. Disapproval is final and frees the reservations. A returned registry can be edited and submitted again; if a rule still matches, its approver path restarts with every approver pending.

## API

The base path is `/v1/cash-receipts/post-dated-check`. IDs are strings except `branchUnitId`. Amounts are numbers. `registryDate` and `pdcDate` are `YYYY-MM-DD`.

| Request | Permission | Response |
| --- | --- | --- |
| `GET /?branchUnitId=` | view | `{ registries, permissions }` |
| `GET /monitoring?branchUnitId=` | view | `{ checks, permissions }`, without loading other registries |
| `GET /permissions?branchUnitId=` | view | The `permissions` object alone, without loading registries |
| `GET /parties?branchUnitId=&type=` | view | `{ id, partyCode, partyName }[]`; `type=Release` adds inactive customers with checks on hand in the branch |
| `GET /transaction-number?branchUnitId=` | view | `{ inputMode: "AUTO" \| "MANUAL", transactionNumber }` |
| `GET /available-checks?branchUnitId=&partyId=&excludeRegistryId=` | view | Detail rows |
| `GET /:id` | view | Registry |
| `POST /` | create | Registry |
| `PATCH /:id` | update | Registry |
| `PATCH /:id/submit` | update | Registry |
| `PATCH /:id/cancel` | cancel | Registry |
| `GET /:id/approval-history` | view | `{ history }`, as in Bank Deposit |
| `GET /:id/audit-trail` | view | `{ events }`, as in Bank Deposit |

`POST` body for a lodgment:

```json
{
  "branchUnitId": 10,
  "registryNo": "",
  "registryDate": "2026-12-23",
  "partyId": "5",
  "type": "Lodgment",
  "remarks": "",
  "details": [{ "pdcDate": "2027-01-15", "pdcBank": "BDO", "pdcNo": "000123", "referenceNo": "", "amount": 100.1 }]
}
```

`POST` body for a release:

```json
{
  "branchUnitId": 10,
  "registryDate": "2027-01-10",
  "partyId": "5",
  "type": "Release",
  "details": [{ "sourceDetailId": "101" }]
}
```

- `PATCH /:id` takes the same body and replaces the whole draft, so detail IDs change. `branchUnitId` is optional and must match the draft. `registryNo` is used only when numbering is Manual.
- `registryNo` is required on `POST` only when numbering is Manual.
- Release lines ignore `pdcDate`, `pdcBank`, `pdcNo`, `referenceNo`, and `amount`, but values that are sent must have the right data type. `sourceDetailId` is ignored on a lodgment.
- `attachments` is an optional array of objects on `POST` and `PATCH /:id`.
- Do not send other fields such as `partyName`, `status`, `totalAmount`, or a line's `id`; global validation rejects them.

A registry response contains `id`, `branchUnitId`, `registryNo`, `registryDate`, `partyId`, `partyCode`, `partyName`, `type`, `remarks`, `totalAmount`, `status`, `details`, `createdBy`, `createdAt`, `updatedBy`, and `updatedAt`. `createdBy` and `updatedBy` are user names or `null`. `status` is `Draft`, `For Approval`, `Posted`, `Disapproved`, or `Cancelled`. Each detail contains `id`, `lineNumber`, `pdcDate`, `pdcBank`, `pdcNo`, `referenceNo`, `amount`, and `sourceDetailId`, which is `null` on a lodgment. Every response with a single registry also contains `attachments`; `GET /` leaves it out.

In `available-checks`, `id` and `sourceDetailId` are both the original lodgment detail ID. `excludeRegistryId` keeps the checks held by that draft in the list.

`permissions` contains `canView`, `canCreate`, `canUpdate`, `canCancel`, and `canExport`.

As in Bank Deposit, `history.status` is the stored value, such as `FOR_APPROVAL`, not the display label.

## Monitoring

`GET /monitoring` returns one row per line of a posted lodgment. `id` is the lodgment detail ID. `releaseId` and `releaseNo` name the posted release of the check; they are `null` while the check is on hand, including while a release is a draft or waiting for approval. Each row also has the check details, `partyCode`, `partyName`, `lodgmentId`, `lodgmentNo`, and the lodgment's `createdBy`, `createdAt`, `updatedBy`, and `updatedAt`. The API does not calculate Matured or Due Soon; the client derives them from `pdcDate`.

## Limitations

- A posted registry cannot be cancelled or reversed.
- `party_id` references `parties` with delete restricted. The service also validates the customer. Company, branch, and user IDs have no foreign key because those records are in the Core database.
- The list, monitoring, and available checks are not paginated.
- If numbering changes from Auto to Manual, a draft that still has a temporary number needs a typed number before it can be submitted. A registry that was already `For Approval` cannot be finally approved; return it for revision, then type a number.
- A registry stays `For Approval` if its approval workflow is deactivated while it is pending, until a matching workflow is active again.
- Tests use mocked persistence. The unique indexes need a check against PostgreSQL with simultaneous requests.

## OCR

`PDCW` is a registered OCR module. The default configuration reads `checkNumber`, `checkDate`, `bankName`, and `totalAmount`, auto-fills values at 85% confidence or higher, and always requires review. The bank is read only from an explicit bank label, because Textract expense analysis has no bank field. Accuracy on real checks has not been measured. Extraction itself stores nothing; the scanned file is stored when the registry is saved.
