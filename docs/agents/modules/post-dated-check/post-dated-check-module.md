# Post Dated Check Module

Module code `PDCW`. The module has a working backend and frontend. This note replaces the original frontend-only specification, which described sample data in browser storage, Copy From, and a Party Code field. None of those exist now; do not restore them from the Git history.

## Where to read

| Topic | Document |
| --- | --- |
| API, data model, numbering, reservations, approval, branch access | `docs/modules/cash-receipts/post-dated-check/POST_DATED_CHECK_DOCUMENTATION.md` |
| User workflow, statuses, screens, test scenarios | `docs/post-dated-check-workflow.md` in `gr8bookslite-frontend` |
| Frontend implementation | `packages/src/products/books/agents/cash-receipts/post-dated-check.md` in `gr8bookslite-frontend` |

Update those documents when behavior changes. Keep this note as a pointer.

## Where the code is

- **Backend:** `src/books/cash-receipts/post-dated-check/`. Models are in `prisma/books/models/accounting.prisma`.
- **Approval decisions:** `src/books/system-administration/approval-management/approval-management.service.ts`, using the helpers in the module's `utils/`.
- **Frontend:** `cash-receipts/post-dated-check/` under each concern folder of `packages/src/products/books/`.

## Rules to keep

- The module records custody only. It creates no journal and does not change invoices, receipts, deposits, or reconciliation.
- `referenceNo` is manual text. Do not add Copy From until real invoice selection is in scope.
- Lodgment check numbers must be unique within the registry, regardless of bank. The same customer, bank, and check number can be active only once in a company.
- A release takes whole checks from posted lodgments of the same branch and customer. The server copies the check details from the lodgment.
- Only Approval Management approves, disapproves, or returns a registry. Without a matching rule, submission posts directly.
- A new lodgment row copies the previous bank. Its suggested check number follows the highest number already entered for that bank and prefix, not the last row, and keeps leading zeros.
- Each overview tab loads only its own data: `GET /` for Registry and `GET /monitoring` for Check Monitoring.

## Tests

```bash
pnpm test post-dated-check
```
