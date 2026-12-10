# Bank Deposit

## Implemented scope

`BD` is a Cash Receipt transaction module with Books persistence and a Core module/permission catalog entry. Its route is `cash-receipts/bank-deposit` (API v1). A draft selects posted `OR` or `CR` records whose posted receipt journal has exactly one debit to an active posting account beneath the company's Cash on Hand parent. The service uses an explicit `BM` / `CASH_ON_HAND_PARENT` mapping when present, otherwise the standard company COA parent (`1010101000`). Standard company COA seeding does not create the BM mapping row. Receipts posted directly to a bank account are ineligible. A database partial unique index reserves each source receipt for at most one active deposit; cancelling a draft releases its source items.

Creating a draft validates company, branch, destination bank, receipt status, currency, exchange rate, and source availability in one transaction. The deposit amount is derived from source cash debits; the client does not submit an amount. Posting rechecks every receipt and creates one balanced `BD` journal: debit the selected bank account and credit each source cash account. It does not create new income. Posted deposits cannot be cancelled through this module; adjustments require a separate approved reversal workflow.

Branch-scoped users may list, inspect, create, post, and cancel deposits only for their assigned branches. Company-scoped users and reserved admin roles retain their existing company-wide access. Available receipts are read in ordered batches so older eligible receipts remain selectable beyond the first 1,000 journals; draft creation checks only its submitted source receipts.

## Current limitations

- Eligible sources are Official Receipt and Collection Receipt only. Acknowledgement and Provisional Receipt require an explicit business decision before inclusion.
- A receipt with split cash debit lines is excluded. Partial deposits are not supported.
- The existing Bank Reconciliation screen is still frontend sample data; it does not yet consume posted `BD` journals. A real reconciliation integration needs its own persistent backend workflow.
- Approval Management does not yet have a `BD` transition handler. This module currently posts directly when the user has `BD:UPDATE` permission. A required approval policy needs an explicit `FOR_APPROVAL` workflow and handler before activation.
- The available receipt API returns all eligible receipts in one response. The backend reads journals in batches, but a paginated API contract may be needed for very high volume branches.

## Verification

Schema validation, backend/frontend type checks, targeted lint, and `bank-deposit-eligibility.spec.ts` cover the new code. Apply both Books migrations (`20261126120000_bank_deposit` and `20261127120000_bank_deposit_schema_alignment`) and reseed Core modules/sidebar before using the module in a database-backed environment. The alignment migration adds the Prisma-required `ON UPDATE CASCADE` rules to three foreign keys and corrects an index name truncated by PostgreSQL; without it, `migrate dev` prompts for another migration.
