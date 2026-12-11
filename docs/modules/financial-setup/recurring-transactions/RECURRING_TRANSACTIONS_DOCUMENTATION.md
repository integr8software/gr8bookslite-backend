# Recurring Transactions Documentation (frontend only)

Recurring Transactions (`RT`) is meant to let users define templates that generate the same accounting document on a schedule, for example monthly rent as an Accounts Payable Voucher. **It has no backend.** There is no NestJS module, Prisma model, API or scheduler. Templates live only in the browser, and nothing is ever generated. This document records what the frontend prototype does now, so that a backend can be designed against it. The sidebar entry is under Financial Setup (`cash-disbursements-recurring-transactions`, code `RT`, permission key `maintenance.recurringTransactions`).

## Persistence and API

| Item | Current implementation |
| --- | --- |
| Backend module, Prisma model, API | None. Nothing under `gr8bookslite-backend/src/books` handles recurring transactions. |
| Storage | `gr8bookslite-frontend/packages/src/products/books/services/financial-setup/recurring-transactions/RecurringTransactionsService.ts` keeps templates in browser `localStorage` under `gr8booksneo.recurring-transactions.items`, with an in-memory copy. Data is per browser and per device, is not shared between users or companies, and is lost when site data is cleared. |
| Seed data | On first load (empty storage) the list shows hard-coded sample templates from `data/financial-setup/recurring-transactions/RecurringTransactionsData.ts` (`InitialRecurringTemplates`). On load, a stored template named "Internet Subcription" is renamed to "Internet Subscription". |
| IDs | New templates get `rt-<timestamp>`. |

Service functions: `loadRecurringTemplates`, `saveRecurringTemplates`, `getRecurringTemplateById`, `upsertRecurringTemplate` (adds `createdAt`/`updatedAt`), `toggleRecurringTemplateStatus` (Active and Paused only), `deleteRecurringTemplate` (hard delete).

## Template model

`types/financial-setup/recurring-transactions/RecurringTransactionsTypes.ts` `RecurringTransactionTemplate`:

- **Identity and document.** `templateName`, `transactionType` with `typeCode`: Accounts Payable Voucher (`APV`), Billing Invoice (`INV`), Journal Entry (`JV`), Cash Disbursement (`CDV`), Cash Receipt (`CRV`). `party`/`partyId`, `projectCostCenter`, `responsibilityCenter`, `referenceDescription`, `defaultAccount` (the first line's account, else `6100 - Rent Expense`), `remarks`.
- **Money.** `amount`, `currency`, `exchangeRate`.
- **Schedule.** `frequency` (Daily, Weekly, Bi-weekly, Monthly, Quarterly, Semi-Annually, Annually), `repeatEvery`, `dayOfMonth`, `startDate`, `endDate` or `noEndDate`, `nextRunDate`, `frequencyDetail` (for example `Monthly (Day 1)`).
- **Generation.** `generationMode`: Automatic, Manual or Generate for Approval.
- **Status.** `Active`, `Paused`, `Completed`, `Draft`, plus `isActive`, `lastGeneratedDate` and `lastGeneratedStatus`.
- **Flags.** `skipWeekendsHolidays`, `autoPauseOnFailure`, `notifyPreparer`, `routeForApproval`, `preventDuplicates` (always saved as true), `sendAlertOnFailure`.
- **Lines.** `entries`: account code and title, quantity, unit price, amount, VAT type, EWT code, responsibility center.
- **Preview.** `upcomingSchedules`: the next runs computed when the template was saved.

## Screens and flow

Routes are under `gr8bookslite-frontend/app/books/financial-setup/recurring-transactions/`: list (`page.tsx`), `add`, `edit/[recordId]`, `view/[recordId]`, `create-from-existing`.

- **List** (`RecurringTransactionsListPage.tsx`, `useRecurringTransactionsListPage.ts`). Tabs: Dashboard, Templates, Generated, History. Cards show due in 7 days and failed runs from the stored templates; Generated is always 0. The Generated and History tabs are empty panels that say a recurring execution service and an audit service must be connected. Row actions: edit, pause or resume, duplicate, delete (immediate, from storage), export of the filtered rows. Filters: transaction type, frequency, status, generation mode, date range and search.
- **Add / Edit / View** (`RecurringTransactionsActionPage.tsx`, `useRecurringTransactionsFormPage.ts`). Cards: Template Details, Schedule Rules, Default Entries, Schedule Preview, Validation. Save asks for confirmation ("Save Template" or "Save as Draft") and returns to the list.
- **Create from existing transaction** (`RecurringTransactionsCreateFromTransactionPage.tsx`). Shows a fixed sample source (APV-000006, National Bookstore, ₱5,303.57) and prefills a template from it. It does not load a real document.
- **Picker options** in `constants/financial-setup/recurring-transactions/RecurringTransactionsConstants.ts` are hard-coded: responsibility centers, currencies (PHP, USD, EUR, JPY), VAT types, EWT codes, accounts in a 4-digit format that does not match the 10-digit Chart of Accounts, parties and projects. None come from Financial Setup or Parties.

## Validation

`validations/financial-setup/recurring-transactions/RecurringTransactionsValidation.ts` (`recurringTransactionTemplateSchema`) runs on Save, not on Save as Draft:

- Required: template name, transaction type, generation mode, responsibility center, currency, reference or description, frequency, start date (ISO date).
- Exchange rate and amount above 0; `repeatEvery` a whole number of at least 1; day of month 1 to 31.
- At least one entry line, and at least one line with a positive amount.
- Party is required except for Journal Entry.
- Unless "no end date" is set, the end date must be a valid date on or after the start date.
- Journal Entry cannot use Automatic generation ("Automatic journal posting requires balanced debit and credit lines"). Line balance itself is not checked.
- The schedule must have at least one upcoming run (`This schedule has no upcoming run.`).

## Schedule preview

`generateUpcomingSchedules(amount, startDate, frequency, dayOfMonth, repeatEvery, endDate, moveWeekends, fromDate)` in `RecurringTransactionsData.ts` returns up to three future runs, in UTC:

- Daily, Weekly and Bi-weekly add 1, 7 or 14 days times `repeatEvery` from the start date.
- Monthly, Quarterly, Semi-Annually and Annually step 1, 3, 6 or 12 months times `repeatEvery`, use `dayOfMonth` clamped to the month end, and skip dates before the start.
- With `moveWeekends`, a Saturday or Sunday run moves to Monday. Holidays are not considered, although the flag is named "skip weekends/holidays".
- Runs after the end date stop the list; past runs are skipped.

## Permissions and access

There is no permission check on any Recurring Transactions screen or action. The module catalog entry (`data/navigation/ModuleCatalogData.ts`) controls only whether the sidebar shows it. Anyone who can open the route can create, change and delete templates, and those changes stay in their own browser.

## Regression checks and verification limits

No automated tests cover this module. Frontend `*.test.ts` files are not kept in this repository (user decision 2026-11-28).

## Known gaps and open items

- **Expected Behavior (not built).** Templates should be stored on the server per company, with permissions, audit and a scheduler that creates real APV, Billing Invoice, JV, CV/DV or receipt documents. Until then the module only shows a design.
- **Unverified Assumption.** Generation rules are not defined anywhere outside the UI. These include approval routing for "Generate for Approval", duplicate prevention, auto-pause on failure, and how VAT/EWT lines become document lines. They need business decisions before backend work.
- **Current Implementation.** `getInitialStatistics` returns fixed demonstration numbers (for example 18 templates, 28 generated this month) regardless of the data; the list page computes its own cards instead.
- **Current Implementation.** The pickers use hard-coded sample data that does not match company master data (Chart of Accounts, Responsibility Centers, Parties, currencies).
- **Current Implementation.** The sidebar key is `cash-disbursements-recurring-transactions`, but the module sits under Financial Setup and its route is `/books/financial-setup/recurring-transactions`.
