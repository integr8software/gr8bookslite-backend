# Cash Voucher Settings

Cash Voucher Settings hold one company-wide **Default Cash Account**. New Cash Vouchers credit this account by default. This follows the user decision of 2026-12-10, which replaced the fixed account-code lookups.

The code is in `src/books/cash-disbursements/cash-voucher/settings/`.

## Persistence and API

| Item | Detail |
|---|---|
| Storage | The company `ModuleSetting` row: `companyId`, `branchUnitId: null`, `moduleCode: 'CV'`. Its `settings` JSON holds `{ defaultCashAccountId: string \| null }`. It is read and written through `ModuleSettingsService.readLayers` / `writeLayer`. There are no branch overrides and no schema change. |
| `GET system-administration/module-settings/cash-voucher` | Returns `{ defaultCashAccount: { accountId, accountCode, accountTitle } \| null }`. |
| `PUT system-administration/module-settings/cash-voucher` | Takes `{ defaultCashAccountId: string \| null }`. The account must belong to the company and be an active posting ASSET account; otherwise 400 `Select an active posting asset account.` Returns `{ message: 'Cash Voucher settings saved.', defaultCashAccount }`. |

## Permissions

- Both routes need `CV_SETTINGS:update` plus company access. Admin and Super Admin pass through the reserved-role bypass. `CV:*` does not grant this permission.
- `CV_SETTINGS` is an extra permission row under the CV module, declared in `prisma/core/seeds/moduleCatalog.ts` and `src/common/constants/module-permission-catalog.constant.ts`.
- The permission row was seeded locally on 2026-12-10 (`pnpm run db:seed:module-catalog:local`). Other environments need the same seed before non-admin roles can be granted it.

## Default account resolution

`CashVoucherService.getDefaultAccounts` (`GET cash-disbursement/cash-voucher/default-accounts`) checks these in order:

1. The Cash Voucher Settings account, if it is still an active posting asset account. A stored account that is no longer usable is ignored.
2. A CV `companyAccountMapping` with role `DEFAULT_CASH_CREDIT`, `CASH_ON_HAND` or `CREDIT_ACCOUNT`.
3. An active posting account titled `Cash on Hand` or `Cash in Hand`.
4. Otherwise 404 `Set the Default Cash Account in Cash Voucher Settings.`

The fixed codes `1010101001` and `startsWith '10101'` were removed.

## Frontend

- Page: route `app/books/cash-disbursements/cash-voucher/settings/page.tsx`, component `CashVoucherSettingsPage`.
  - One Default Cash Account dropdown of active posting asset accounts.
  - Saving asks "Save Cash Voucher settings?" first.
  - After a save, the default-accounts query is refreshed.
- The Cash Voucher overview shows a Settings button when the user can manage settings (`useCashVoucherSettingsAccess`).
- The frontend calls the routes through the generated `cashVoucherSettingsController*V1` functions (`CashVoucherSettingsApi.ts`).

## Tests

- `settings/cash-voucher-settings.service.spec.ts` covers:
  - saving a valid account;
  - rejecting an account that is not an active posting asset account;
  - the `CV_SETTINGS` requirement;
  - ignoring a stored account that is no longer usable.
- `cash-voucher.service.spec.ts` checks that the settings account comes first, and that the fallback lookup uses no account code.

## Open items

- **Current Implementation.** Bank Deposit still falls back to fixed code `1010101000` (`src/books/cash-receipts/bank-deposit/bank-deposit.service.ts`). It was out of scope for this change.
- **Current Implementation.** The Cash Voucher form still has fixed-code display fallbacks when a copied source has no credit account: `20101010` for APV and `1010102000` for RFR (`useCashVoucherActionPage.ts`). These were not changed.
