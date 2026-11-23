# Cash Advance Type Maintenance

Neo AI registers `CATM` under Financial Maintenance with the standard explain and open tools. Cash Advance Type aliases resolve to `CATM` separately from Cash Advance (`CA`). Catalog coverage and alias precedence are verified by `src/books/ai-assistant/catalog/ai-module-profile.registry.spec.ts`.

`CATM` is the Cash Advance Type Maintenance module. Its permission controls the maintenance page and writes; Cash Advance users may read the type catalog to select a type for a request. The company-wide type catalog stores a unique, immutable `code` separately from `name`.

New codes use the Transaction Number Setup sequence for `CATM`. The default is automatic `CATM` plus six digits, starting at 1. Administrators can change the format or use manual input. The sequence must cover all branches because types belong to the company, not a branch. Existing records are assigned codes in creation order by the database migration; the numbering helper skips already issued codes.

Company provisioning and the maintenance seed add the fourteen standard types in the requested order. The seed uses the standard `CATM` code format and skips codes already assigned to the company; later interactive creation uses the configured sequence and skips issued codes. Existing names match case-insensitively. The seed does not change an existing type's status or settings. Seeded types are active with optional limit, term, due basis, and payment method unset, so the Cash Advance module settings supply applicable defaults. Their Advance Account is assigned from the valid company default as described below. The maintenance seed is rerunnable after Core module seeding.

## Advance Account ownership

Decision 2026-11-23: a Cash Advance Type maps directly to its Account Title / Account Code. It no longer references a Disbursement Type.

Cash Advance Type owns `advanceAccountId`, a Chart of Accounts ID that must be an active, non-deleted posting account in the same company. All chart account categories are eligible. The API returns `advanceAccountId`, `advanceAccountCode` and `advanceAccountTitle`. `GET /maintenance/cash-advance-type/advance-accounts` returns eligible posting accounts (`accountId`, `accountCode`, `accountTitle`) to CA or CATM viewers. Active types require a valid account when saved or activated; missing configuration prevents any new Cash Advance save, including drafts. The maintenance drawer and reviewed imports require an explicit selection; imports match the account by title, code or ID.

Migration `20261123150000_cash_advance_type_direct_account` copies each type's former Disbursement Type expense account into `advance_account_id` and drops `advance_disbursement_type_id`. New Cash Advances store their account snapshot with `disbursementTypeId`/`disbursementTypeSnapshot` left null; older records keep their saved type for history. Regression coverage: `cash-advance-type-account.spec.ts`, `cash-advance-type.service.spec.ts`, and `seed/cash-advance-type.seed.spec.ts`.

New company provisioning seeds chart accounts and Disbursement Types before Cash Advance Types. Newly seeded types use the expense account of the company's unique valid Advances To Employees Disbursement Type. Repeat seeding leaves existing types untouched. Multiple types may share an account; employees are still recorded on each request/detail and their balances remain separate.

Party Management no longer contains an employee advance account. Employee Payable remains its independent reimbursement default. The SQL-only development reset and existing-type backfill are documented in `docs/deployment/database/cash-advance-type-account-cutover.md`. The migration is a destructive development cutover, not a historical conversion; application code contains no cleanup or employee advance-account fallback.
