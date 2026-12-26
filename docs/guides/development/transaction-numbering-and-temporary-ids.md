# Transaction Numbering and Temporary IDs

This is the shared implementation and repair guide for most transaction modules. Replace `<module>` with the module code. Apply the same rules to create, update, submission, and status transitions; document any business-approved exception before implementing it. This guide defines the target behavior, not a guarantee that every existing module or shared helper already implements it.

## Terms and preferred names

- **Transaction number (`transactionNo`):** the permanent public document number used in reports, references, search, and integrations. `transNo` and `transactionNo` have the same business meaning; prefer `transactionNo` for new code and contracts. Preserve existing `transNo` compatibility until a coordinated migration updates persistence, DTOs, API consumers, and references.
- **Temporary ID (`temporaryId`):** a system-generated reference for a saved record that has not reached issuance. Keep it separate from the permanent number.
- **Issuance:** the explicitly defined business transition that assigns the permanent transaction number, such as approval, submission without approval, or posting.
- **Preview:** a suggested number shown before saving. It is not reserved; the backend save response supplies the authoritative number.

Prefer `<module>TMP-000001` for the default temporary format over `<module>-TMP-000001`. Use six-digit padding by default. Prefix, padding, and suffix remain configurable: do not strip a configured separator or rewrite existing saved numbers to enforce the default.

The shared generator currently formats temporary IDs as `<prefix>TMP-<padded temporary sequence><suffix>`. A prefix of `<module>` produces `<module>TMP-000001`; a prefix ending in `-` produces `<module>-TMP-000001`. This is a format preference, not a uniqueness mechanism.

## Display contract

Use **Temporary** for the displayed number while the record is unissued, including any suggested temporary number on an unsaved form. Mark an unsaved suggestion as a preview. Use **Transaction Number** after issuance. Do not present a suggestion as an actual saved number or label a temporary value as permanent.

For persisted records, select the permanent `transactionNo` after issuance and `temporaryId` before issuance. Apply this choice consistently to headers, lists, detail views, print/PDF, exports, search, and copy/reference pickers. If a legacy module stores its temporary value in `transNo`, adapt its display and promotion explicitly until the fields are migrated. Use stable record IDs for relationships; changing the displayed number must not break references.

## Approval-aware save and update

Resolve the applicable active approval setup on the backend for the company and `<module>`, including branch and other rule criteria where supported. Validate that the matched workflow has the approvers and requirements needed to submit. An invalid or incomplete workflow must produce a clear validation error; do not treat it as no approval setup.

Create and update must use the same status and numbering decision. Saving an existing record must also validate its current state, permissions, and allowed transition before allocating a number.

| Action / condition | Status and numbering behavior |
| --- | --- |
| Unsaved form | Show a temporary preview where supported; consume neither counter. |
| Save as Draft | Save as Draft, allocate a temporary ID only if missing, and leave the permanent number unissued. |
| Submit with applicable active approval setup | Validate the workflow, save as For Approval, and allocate or preserve the temporary ID. Do not issue a permanent number early. |
| Submit without applicable active approval setup | Apply the documented no-approval status and issuance policy. If submission is the issuance point, allocate the permanent number immediately. If issuance occurs later, retain a temporary ID until that transition. Never send the record to an approval queue with no applicable workflow. |
| Update an unissued record | Preserve its temporary ID; apply the same Draft/submission rules as create. Allocate a permanent number only when the update reaches the issuance point. |
| Reach the defined issuance point | Allocate the permanent number once, update status, and clear the active `temporaryId` atomically. Preserve the old reference in history or an alias if it must remain searchable. |
| Update an issued record / repeat issuance | Preserve the permanent number. A retry or ordinary edit must not allocate either number again. |
| Reject, cancel, or delete | Follow the documented transition policy. Do not recycle a committed number or decrement its counter. |

Approval presence alone does not define issuance. Each `<module>` must declare its approval path, no-approval path, and issuance point. If no-approval submission intentionally remains Draft, document that behavior and the action that eventually issues the record. Do not copy a legacy Draft fallback without deciding its business meaning.

Do not allow an ordinary update to return an issued record to an unissued numbering state. Any permitted reversal must have an explicit policy that preserves the issued number and audit history. Changing approval setup must not silently renumber existing records or bypass their pending approval; validate the allowed transition under the workflow policy.

## Shared numbering infrastructure and fallback

Use helpers exported by `src/books/system-administration/transaction-number-sequences/transaction-number-sequence.helper.ts`:

- `suggestTransactionNumberForCompanyBranch`: permanent-number preview.
- `suggestTemporaryTransactionNumberForCompanyBranch`: temporary-number preview.
- `resolveTransactionNumberForCompanyBranch`: permanent allocation for automatic mode or validation of a requested manual number.
- `generateTemporaryTransactionNumberForCompanyBranch`: temporary allocation.
- `resolveTransactionNumberSequenceForCompanyBranch` and `resolveTransactionNumberScopeForCompanyBranch`: sequence configuration and scope resolution.
- `formatTransactionNumber`: configured permanent-number formatting without reservation.

Pass the company, branch, and `<module>` code. For allocation, pass the database transaction client used to save the record. Never construct numbers or advance counters in frontend code.

An applicable active transaction number setup takes precedence. Honor its input mode, prefix, suffix, padding, starting number, and resolved scope. For automatic mode, ignore a stale client suggestion and allocate on the backend. For manual mode, validate the entered permanent number at issuance; manual values need not be consecutive and must still be unique. Temporary references remain system-generated.

Fallback applies only when setup is missing and the operation explicitly supports creating default setup. The permanent resolver/suggestion supports `createDefaultIfMissing`; the default setup uses automatic mode, `<module>` as prefix, six-digit padding, no suffix, and counters starting at 1. The current fallback creates defaults only when no setup exists for that company/module. It does not override existing manual, inactive, or partially configured setup.

The temporary helpers currently require existing setup and do not automatically create fallback setup. An implementation that supports temporary saves without setup must resolve/create the approved default first in the same protected transaction. Otherwise return a clear setup error. Never reset counters or introduce a second hard-coded allocator as a fallback.

## Manual numbering on unissued records (decision 2026-11-29)

Cash Receipt (OR, CR, AR, PVR), Cash Disbursement (CV, DV, PCV, PCR, RFP, RF, RFR, ATS, CA) and JV follow the Sales Invoice rule in `docs/modules/sales/sales-invoice-numbering.md`:

- MANUAL: a Draft or For Approval save stores the typed number as `transactionNo` and keeps the temporary ID in its own field. The typed number is checked for duplicates, excluding the record itself, and may change until issuance. Issuance (submit, approval or post) uses it. A status-only issuance with no typed number fails with "Transaction number is required".
- AUTO: an unissued record keeps `transactionNo` equal to its temporary ID. Issuance allocates from the sequence and ignores client numbers.
- An issued number never changes on edit. A record leaving Draft with a temporary ID always gets a permanent number.
- A value containing `TMP-` is never accepted as a manual number.
- Helpers: `resolveUnissuedTransactionNumber` (unissued saves) and `pickRequestedTransactionNumber` (the typed number to pass to `resolveTransactionNumberForCompanyBranch` at issuance).
- The frontend never formats numbers. It reads the mode from the setup bootstrap and the Auto preview from `GET /system-administration/transaction-number-sequences/:moduleId/temporary-preview`. The number field is editable only under MANUAL.

## Cash Receipts always need approval (decision 2026-12-14)

CR, OR, AR and PVR are issued only by final approval in Approval Management:

- Submitting without an active approval workflow whose rule and approver match is rejected. The receipt stays a Draft with its temporary ID (AUTO) and is never posted automatically.
- Final approval posts the receipt and allocates the permanent number from the module's transaction number setup.
- The receipt status endpoints reject a direct move to Posted.
- Submitting a receipt saves `submittedAt` and `submittedByUserId`. So does editing a posted CR, because the edit submits it again. Both fields are cleared when the receipt returns to Draft: returned for revision, Uncancel, or Undo Disapproval.
- The approval record of a receipt is stored under `<module>-<record id>` (for example `OR-8`), never under its transaction number, which changes at issuance. Approval history and the direct disapproval check look it up by that key.
- Editing a posted CR also needs a matching workflow; without one the edit is rejected.

## Sequence integrity: last committed save and concurrent requests

Maintain independent permanent and temporary sequences for each resolved scope. The next automatic allocation follows the last committed allocation in that sequence, starting at the configured starting number when there is no history. For example, after `<module>TMP-000041`, two successful concurrent temporary saves should commit `000042` and `000043`. Permanent issuance follows its own counter; issuing a previously saved draft must not advance the temporary counter.

"Last saved" means serialized, committed allocation order in the resolved scope, not form-open order, request-arrival order, timestamp order, or the last row visible in one branch. A company-wide scope must consider all participating branches. Do not use an unprotected `MAX(...) + 1`, record count, or frontend preview to allocate.

Required guarantees:

1. Validate data, references, permissions, approval setup, and transition before allocation where possible. Recheck state-dependent conditions inside the protected save transaction.
2. Serialize competing allocations in the resolved scope using database row locks, a scope lock, or serializable transactions with bounded retries. Shared scopes must protect all participating sequence rows with a consistent lock order. Protect default-setup creation and record promotion as well.
3. Read the authoritative counter, allocate, advance it, save the record and details, and write required audit/workflow changes in one database transaction. A failed save must roll back the counter advance. Do not allocate through the root Prisma client before opening the save transaction.
4. Validate the actual number being persisted, not only the incoming suggestion. Use the permanent helper's `isIssued` callback and database uniqueness constraints in the same effective scope. Temporary IDs need their own collision validation and uniqueness guard; the temporary helper has no `isIssued` callback.
5. On a serialization/deadlock or retryable generated-number collision, roll back and retry the complete transaction with a fresh counter and fresh record state. Bound retries and return a clear conflict if exhausted. A user-entered duplicate manual number requires correction rather than silently changing it.
6. Make promotion conditional on the record still being unissued. Lock or conditionally update the record so two simultaneous approvals cannot consume two permanent numbers. Define idempotency for duplicate create submissions and retrying a request after an uncertain response; sequence locks alone do not prevent two distinct records from being created.
7. Preserve existing numbers on repeated saves. Return both fields consistently from create, update, list, detail, and transition responses; refresh frontend queries using the saved response.

The existing helpers read counters and then update them; calling a helper alone does not provide concurrency serialization. The permanent helper can skip already-issued values through `isIssued`, while the temporary helper directly formats its current counter. Passing a transaction client is necessary for rollback, but a transaction at default isolation plus a pre-save uniqueness check is not sufficient to prevent competing allocations. Verify the locking/isolation, retries, and database constraints at the call site and in the shared allocator.

Prevent avoidable jumps caused by previews, failed saves, ordinary edits, and retries. A committed number remains consumed after cancellation or deletion. Historical collisions may require advancing past occupied values; do not fill those gaps by reusing old numbers. Configured starting numbers, format changes, and manual numbering are explicit exceptions to strict consecutive output. State these limits when describing the sequence as gap-free.

For legacy repairs, reconcile counters with the last committed allocation in the matching company/module/scope and format before enabling the repaired allocator. Do not parse unrelated prefixes or suffixes into one sequence. Preserve committed history, prevent resetting a counter below previously allocated values, and verify constraints against existing duplicates before adding them.

## Implementation and repair checklist

- [ ] Declare `<module>`, numbering scope, approval criteria, and issuance points for approval and no-approval paths.
- [ ] Use `transactionNo` for new contracts; map legacy `transNo` consistently and plan compatible migrations.
- [ ] Configure the temporary format and display label; preserve existing saved references.
- [ ] Use one backend status/numbering policy for create, update, submission, and status transitions.
- [ ] Honor configured automatic/manual setup and support only the documented missing-setup fallback.
- [ ] Persist separate permanent and temporary fields with uniqueness guards matching the resolved scope, including shared branches.
- [ ] Allocate and persist with counter updates in a serialized, rollback-safe transaction; add bounded conflict retries and idempotent issuance.
- [ ] Preserve numbers on ordinary edits and retries; validate the allocated value and retain historical references where needed.
- [ ] Update DTOs, response mappings, backend OpenAPI, and generated frontend clients for contract changes.
- [ ] Align forms, tables, reports, exports, search, and copy/reference flows with Temporary versus Transaction Number.

## Required verification

Test behavior and inspect persisted records and counters, not only the displayed result:

- Draft create/update preserves one temporary ID; previews and ordinary edits consume no numbers.
- Submission and update behave consistently with valid approval setup, absent setup, and invalid setup.
- Issuance promotes once, clears the active temporary ID, and preserves references; repeated or concurrent issuance consumes one permanent number.
- Automatic/manual modes and supported missing-setup fallback honor configuration and uniqueness.
- Concurrent distinct saves produce unique consecutive automatic allocations in one scope, including shared branches; independent scopes follow their own counters.
- Validation failure, failed detail/audit writes, and transaction retries leave no orphan allocation or avoidable sequence jump.
- Duplicate create retries follow the idempotency policy; manual duplicates return a clear error.
- Cancellation/deletion does not reuse committed numbers; legacy collisions and counter reconciliation preserve history.
- Saved API responses and every display surface select the correct number and label.

## Source references

- `src/books/system-administration/transaction-number-sequences/transaction-number-sequence.helper.ts`
- `src/books/system-administration/transaction-number-sequences/services/transaction-number-sequence-generator.service.ts`
- `src/books/system-administration/transaction-number-sequences/types/transaction-number-sequence-runtime.types.ts`
- `src/books/system-administration/transaction-number-sequences/utils/transaction-number-format.util.ts`
- `src/<domain>/<module>/<module>.service.ts` (adapt to the module's directory structure)
- `prisma/schema.prisma` (number fields, counters, scope, and uniqueness constraints)
- `gr8bookslite-frontend/app/src/hooks/modules/<module>/`
- `gr8bookslite-frontend/app/src/ui/modules/<module>/`
