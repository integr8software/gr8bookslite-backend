# Transaction Numbering and Temporary IDs

This guide defines how transaction modules should use configured transaction number sequences, temporary IDs, and permanent transaction numbers. It is intended for developers adding or updating backend and frontend transaction modules.

## Terms

- **Transaction number (`transNo`, `transactionNo`, or the module equivalent):** the public document number used by users, reports, references, search, and integrations.
- **Temporary ID (`temporaryId`):** a system-generated number for a saved draft or a transaction waiting for approval. It uses the configured module prefix and the `TMP-` marker, for example `PO-TMP-000001`.
- **Permanent number:** a number allocated from the regular configured sequence when the transaction reaches the module's defined issuance point. This is the user-facing transaction number after issuance.
- **Preview:** a client-side suggestion for an automatic number. A preview is not a reservation and must not be trusted as the final allocated number.

## Numbering infrastructure

Use the shared helpers exported by `src/modules/system-administration/transaction-number-sequences/transaction-number-sequence.helper.ts`:

- `suggestTransactionNumberForCompanyBranch` provides a suggestion for the UI.
- `resolveTransactionNumberForCompanyBranch` resolves and allocates a permanent number, honoring the configured input mode, scope, and issued-number check.
- `generateTemporaryTransactionNumberForCompanyBranch` allocates a temporary number using the sequence's temporary counter.
- `formatTransactionNumber` formats the configured sequence for preview purposes.

The generator builds temporary IDs as `<prefix>TMP-<padded temporary sequence><suffix>` and increments the temporary counter. Do not build numbers by hand or advance sequence counters in frontend code. Pass the module code, company, and branch to the shared helpers, and use their configured sequence scope and collision behavior.

## Lifecycle contract for new modules

Before implementation, decide and document the exact issuance point for that module. A common lifecycle is:

| Record state | Number behavior |
| --- | --- |
| Unsaved form | Show a preview when automatic numbering is configured; otherwise leave a manual field empty. |
| Saved Draft | Allocate and persist a temporary ID. |
| For Approval | Keep the same temporary ID while approval is pending. |
| Issued state (for example, Approved or Posted) | Allocate and persist a permanent number once, then clear `temporaryId`. |
| Rejected, cancelled, or deleted | Follow an explicit module policy; do not silently reuse an allocated number. |

Some modules may issue a permanent number earlier or use different statuses. That is a business rule: specify the issuance status and transition before implementing it. Never infer issuance solely from the presence of an approval workflow.

### Backend requirements

1. Keep the public transaction number and temporary ID semantics clear. Prefer storing the temporary value in `temporaryId` and treating the public number as the permanent number. If a legacy schema stores the temporary value in the public number field while pending, document that choice and ensure promotion replaces it everywhere.
2. Generate temporary IDs only for states that are meant to remain unissued. Do not allocate a temporary ID for a record that is immediately issued.
3. At the issuance transition, allocate the permanent number and update the status, public number, and temporary ID atomically in a database transaction. Make the transition idempotent so retries cannot consume multiple numbers or issue the record twice.
4. Validate uniqueness in the configured company/branch/module scope. Use the shared sequence helper's `isIssued` callback (or equivalent module-aware check) and database uniqueness constraints as a final guard.
5. When editing a pending record, preserve its existing temporary ID. Do not consume a new temporary number for every save. Do not allow an edit to overwrite an issued permanent number unless the business explicitly permits it.
6. Return both number fields consistently from create, update, list, detail, and status-transition responses. Keep search and reference resolution aligned with the canonical user-facing number and any temporary reference that must remain searchable.
7. Handle concurrent allocations and conflicts with the established transaction-number helper and retry/conflict pattern used by the module. Never rely on a frontend preview for uniqueness.

### Frontend requirements

1. Treat automatic form numbers as previews. They may be stale by submit time; the saved response from the backend is authoritative.
2. Disable editing for an automatically generated number according to the module's configured input mode. For manual mode, require a user-entered number and let the backend validate it.
3. Display a temporary ID clearly while the record is Draft or For Approval. After issuance, display the permanent transaction number. Avoid labeling a `TMP` value as a permanent document number.
4. Use the same display choice in the form header, list/table, detail view, print/PDF, exports, and copy/reference pickers.
5. Refresh list/detail queries from the server response after saves and status transitions so the issued number appears immediately.

## Current purchase request and purchase order behavior

The purchasing modules currently use `transNo` for the temporary value as well as the public number, and separately return `temporaryId`:

- Purchase Order creation generates a temporary ID when the resolved status is Draft or For Approval. For other statuses it resolves a permanent number. Its update path also generates/preserves a temporary ID for Draft/For Approval and clears it for other statuses.
- Purchase Request creation always generates a temporary ID and writes it to `transNo`, independent of status. Its update path preserves or generates a temporary ID and writes it to `transNo` as well.
- Purchase Request status changes update status and audit timestamps but do not promote `transNo` to a permanent number or clear `temporaryId`.
- Both purchasing frontends currently display `transNo` in their number fields and list rows. Therefore, users see the temporary value as the displayed number. `temporaryId` is included in backend response mappings but is not used to select a separate display label.

These details describe current implementation, not the recommended contract above. If changing purchasing behavior, first decide whether PR/PO numbers become permanent on approval, posting, or another explicit state transition. Then update the backend transition and all frontend/document outputs together, preserving references to records that still have a temporary number.

## Implementation checklist for a new transaction module

- [ ] Choose a module code and configure its transaction number setup, prefix, padding, suffix, scope, and input mode.
- [ ] Define the temporary and permanent states, including the precise issuance transition.
- [ ] Add persistent fields and appropriate uniqueness/index constraints for public and temporary numbers.
- [ ] Use the shared helper for previews, temporary allocation, and permanent allocation.
- [ ] Keep allocations, status transitions, and number promotion atomic and retry-safe.
- [ ] Preserve temporary IDs through pending edits; clear them only when a permanent number is assigned.
- [ ] Return the number fields in every API response shape and validate scope/collisions on the backend.
- [ ] Display the correct number/status consistently across forms, tables, detail screens, reports, exports, search, and copy-from flows.
- [ ] Add coverage for automatic and manual modes, pending states, issuance/promotion, duplicate numbers, retries, and status-transition behavior.

## Source references

- `src/modules/system-administration/transaction-number-sequences/transaction-number-sequence.helper.ts`
- `src/modules/system-administration/transaction-number-sequences/services/transaction-number-sequence-generator.service.ts`
- `src/modules/purchasing/purchase-order/purchase-order.service.ts`
- `src/modules/purchasing/purchase-request/purchase-request.service.ts`
- `prisma/schema.prisma` (`PurchaseOrder.temporaryId`, `PurchaseRequest.temporaryId`)
- `gr8bookslite-frontend/app/src/hooks/modules/purchasing/{purchase-order,purchase-request}/`
- `gr8bookslite-frontend/app/src/ui/modules/purchasing/{purchase-order,purchase-request}/`
