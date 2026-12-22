# Bank Deposit

## Implemented scope

`BD` is a Cash Receipt transaction module with Books persistence and a Core module/permission catalog entry. Its route is `cash-receipts/bank-deposit` (API v1). A draft selects posted `OR` or `CR` records whose posted receipt journal has exactly one debit to an active posting account beneath the company's Cash on Hand parent. The service uses an explicit `BM` / `CASH_ON_HAND_PARENT` mapping when present, otherwise the standard company COA parent (`1010101000`). Standard company COA seeding does not create the BM mapping row. Receipts posted directly to a bank account are ineligible. A database partial unique index reserves each source receipt for at most one active deposit; cancelling a draft releases its source items.

Creating a draft validates company, branch, destination bank, receipt status, currency, exchange rate, and source availability in one transaction. The deposit amount is derived from source cash debits; the client does not submit an amount. Submission rechecks every receipt and creates one balanced `BD` journal: debit the selected bank account and credit each source cash account. An applicable BD approval rule keeps the deposit and journal For Approval; otherwise both post immediately. Final approval rechecks source eligibility before posting the deposit and journal. Disapproval releases the reserved receipts. It does not create new income. Posted deposits cannot be cancelled through this module; adjustments require a separate approved reversal workflow.

Deposit slips and supporting documents are saved with the draft and may be updated while it remains Draft. The approval history and audit trail endpoints serve the transaction support panel. The migration `20261210120000_bank_deposit_approval` adds approval statuses, attachment storage, and disapproval metadata.

Bank Deposit uses the `BD` Transaction Number Setup for its `depositNo`. The add form requests a non-reserving preview and the current Auto/Manual input mode. Draft creation is the existing Bank Deposit numbering point: Auto allocates the configured number in the same database transaction as the deposit, while Manual validates the entered number and checks for duplicates in the configured scope. Subsequent submission and approval preserve that number. `depositSlipNo` remains an independent bank-issued reference. Existing draft and posted numbers are not renumbered.

`GET /v1/cash-receipts/bank-deposit/transaction-number?branchUnitId=<id>` returns `{ inputMode, transactionNumber }`. `inputMode` is `AUTO` or `MANUAL`; `transactionNumber` is the next available BD number in Auto mode and an empty string in Manual mode. The preview does not reserve a number.

The Bank Deposit API accepts an 8 MB JSON request body so the attachment component's 5 MB total file allowance can be sent as data URLs. Other API routes retain the general JSON body limit.

The bank-choice response includes the destination GL account code and title. Available receipts include their cash GL account code and title. These read-only fields support a proposed accounting entry preview before saving a draft; the service still derives and rechecks all amounts and accounts during create and post.

Saved deposit item responses resolve the Party Name from each source receipt's party-name snapshot, batched by OR and CR IDs for deposit lists. This supports the read-only accounting entries table without adding a separate editable party field to Bank Deposit.

Branch-scoped users may list, inspect, create, post, and cancel deposits only for their assigned branches. Company-scoped users and reserved admin roles retain their existing company-wide access. Available receipts are read in ordered batches so older eligible receipts remain selectable beyond the first 1,000 journals; draft creation checks only its submitted source receipts.

## Current limitations

- Eligible sources are Official Receipt and Collection Receipt only. Acknowledgement and Provisional Receipt require an explicit business decision before inclusion.
- A receipt with split cash debit lines is excluded. Partial deposits are not supported.
- The existing Bank Reconciliation screen is still frontend sample data; it does not yet consume posted `BD` journals. A real reconciliation integration needs its own persistent backend workflow.
- BD submission requires `BD:UPDATE` permission. Approval Management controls decisions on deposits that enter For Approval; the BD post route cannot bypass a matching approval rule.
- The available receipt API returns all eligible receipts in one response. The backend reads journals in batches, but a paginated API contract may be needed for very high volume branches.

## Verification

Schema validation, backend/frontend type checks, targeted lint, and `bank-deposit-eligibility.spec.ts` cover the new code. Apply both Books migrations (`20261126120000_bank_deposit` and `20261127120000_bank_deposit_schema_alignment`) and reseed Core modules/sidebar before using the module in a database-backed environment. The alignment migration adds the Prisma-required `ON UPDATE CASCADE` rules to three foreign keys and corrects an index name truncated by PostgreSQL; without it, `migrate dev` prompts for another migration.
