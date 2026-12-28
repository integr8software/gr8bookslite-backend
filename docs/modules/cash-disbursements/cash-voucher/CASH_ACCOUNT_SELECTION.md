# Cash Voucher Cash Account Selection

Decision 2026-12-23: Cash Voucher Settings (its page, Module Settings panel and `CV_SETTINGS` permission) was removed. Cash on Hand Group and Cash on Hand are set only in Default Accounts. The Cash Account Selection option is also set there, in the Cash and Bank section.

## Modes

| Mode | Cash Voucher form |
|---|---|
| `single` (default) | The Cash Account field is hidden. The voucher credits the Cash on Hand account (`CV:CASH_ON_HAND`). |
| `multiple` | The Cash Account field lists the active posting accounts under the Cash on Hand Group (`BM:CASH_ON_HAND_PARENT`). The Cash on Hand account is always listed. |

A saved voucher keeps its cash account in either mode.

## Persistence and API

| Item | Detail |
|---|---|
| Storage | The company `ModuleSetting` row: `branchUnitId: null`, `moduleCode: 'CV'`, key `cashAccountSelection`. No schema change. |
| `GET financial-setup/account-defaults/cash-account-selection` | Returns `{ cashAccountSelection }`. Needs `DFA:view`. |
| `PUT financial-setup/account-defaults/cash-account-selection` | Takes `{ cashAccountSelection: 'single' \| 'multiple' }`. Needs `DFA:update`. |
| `GET cash-disbursements/cash-voucher/default-accounts` | Also returns `cashAccountSelection` and `cashAccounts` (filled only in `multiple`). |

The group walk is `findCashOnHandPostingAccounts` in `src/books/financial-setup/chart-of-accounts/utils/cash-on-hand-accounts.util.ts`, shared with Bank Deposit.

The mode is not enforced when a voucher is saved; only the form applies it.

## Removed permission

`CV_SETTINGS` is no longer in `prisma/core/seeds/moduleCatalog.ts`. Run the module catalog seed in each environment so `seedModules` marks the permission row inactive.
