# Sales Invoice payment terms

Implemented 2026-11-23.

## Rule

- Default terms: the first linked Delivery Receipt (`delivery_receipts.terms_snapshot`, in DR No. order), else the customer master term (`parties.term_id`).
- Sales Orders have no terms. The DR terms already default from the customer, so the SO is covered through the DR.
- Changing the default needs the Sales Invoice module setting `allowTermsOverride` (module code `SI`, default `false`), read with `ModuleSettingsService.getSalesInvoiceSettings` (branch override first, then company default).
- `SalesInvoiceService.assertTermsAllowed` runs on create and update. It rejects terms that differ from the default when the setting is off. Blank terms, and terms already saved on the invoice, are always accepted so older records can still be saved.

## Persistence

- `sales_invoices.term_id` (resolved by name, non-HOUR terms) and `sales_invoices.terms_snapshot` (term name, VarChar 150).
- Migration `prisma/books/migrations/20261123090000_sales_invoice_terms_snapshot` backfills the snapshot from `form_values.terms`.
- Responses return `terms` from `terms_snapshot`, falling back to `form_values.terms`.

## Due date

- `due_date` = `invoiceDate` + matched term, computed on create and update by `calculateTermDueDate` (`src/books/maintenance/terms-maintenance/terms-due-date.util.ts`). Example: 17 Nov 2026 + 120 Days = 17 Mar 2027.
- DAY adds calendar days. MONTH and YEAR keep the day of month and clamp to the month end.
- No matched term (blank or unknown name): the submitted `dueDate` is saved.

## VAT settings

- SI module settings also hold `vatRegistered` (default `true`). No migration; module settings are JSON.
- `pricesVatInclusive` was removed (2026-11-27): it duplicated the customer Default Tax Treatment. A manual SI line is VAT inclusive only from the SO line flag, the customer treatment "Inclusive", or an "... Inclusive" item VAT type. A stored key in old settings JSON is ignored.
- `SalesInvoiceService.assertVatAllowed` (create/update) rejects lines with VAT when `vatRegistered` is false: "This company is set as Non-VAT in Module Settings; remove VAT from the invoice lines."
- Line VAT itself is resolved in the frontend (company > customer Output VAT > item VAT type); see the frontend `agents/sales/sales-invoice.md`.

## Line discount settings

- SI module settings `allowManualDiscounts` (default `false`) and `maxLineDiscountPercent` (default `0` = no limit).
- `SalesInvoiceService.assertDiscountsAllowed` (create/update):
  - Over the max: "Discount on <item> exceeds the maximum line discount of N%."
  - Manual off, and the line has no matching active Sales discount (`discounts`, by `discountMaintenanceId`, value and type checked): "<item> has a manual discount; choose a discount from Discount Maintenance."
  - Lines copied from a DR (`sourceDeliveryReceiptLineId`) skip the manual rule. Lines unchanged from the saved invoice are accepted.

## CWT receivable account

- Tax Maintenance role `CREDITABLE_WITHHOLDING_TAX_ACCOUNT` (module `TXM`) maps to **1010104008 Creditable Withholding Tax (ASSET)**, not 2010002001 (LIABILITY). Sales CWT withheld by customers is a receivable.
- New companies: `chart-of-accounts-system-groups.seed.ts`. Existing companies: migration `20261123120000_cwt_receivable_account` repoints the mapping where it still used 2010002001 and moves the "Tax Creditable Withholding Tax Account" group tag. Posted journal entries are not changed.
- Test: `src/books/maintenance/chart-of-accounts/seed/chart-of-accounts-system-groups.seed.spec.ts`.

## Settings API

- `GET /api/v1/system-administration/module-settings` returns `salesInvoice: { allowTermsOverride }`.
- `PUT /api/v1/system-administration/module-settings/sales-invoice` saves it (requires `MS:update`).

## Tests

- `src/books/sales/sales-invoice/sales-invoice.service.spec.ts` (`payment terms` block).
- `src/books/system-administration/module-settings/module-settings.service.spec.ts` (`sales invoice settings` block).
