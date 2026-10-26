# GR8 NEO Phase 2.0 — Prisma Multi-file Schema

## 1. Previous Prisma structure

The repository had one `prisma/schema.prisma` containing the PostgreSQL datasource, Prisma Client generator, and all 136 models and 101 enums. Prisma migrations remained under `prisma/migrations/` (168 migration directories). `prisma.config.ts` pointed Prisma CLI at the single schema file and retained the existing migration and seed configuration.

## 2. New Prisma structure

The project still has one Prisma schema, one generated client, one datasource, and one PostgreSQL database. The schema is now assembled from the root configuration file and domain-owned declaration files:

```text
prisma/
  schema.prisma                 # generator and datasource
  migrations/                   # existing history, unchanged
  models/
    core/
      auth.prisma
      billing.prisma
      company.prisma
      platform.prisma
      reference.prisma
      workspace.prisma
    books/
      accounting.prisma
      inventory.prisma
      maintenance.prisma
      purchasing.prisma
      sales.prisma
```

The Core/Books labels express current domain ownership. Prisma still parses these files as one schema, so relations between the domains remain ordinary Prisma relations backed by the same database.

## 3. Model ownership inventory

The full inventory is grouped by its physical schema file. There are 136 models in total.

| Domain / file | Models |
|---|---|
| Core — `models/core/auth.prisma` | `User`, `UserAuthIdentity`, `AuthSessionHandoff`, `EmailVerificationCode` |
| Core — `models/core/billing.prisma` | `SubscriptionPlan`, `SubscriptionPlanPrice`, `SubscriptionPlanUsageRule`, `SubscriptionPlanDiscountTier`, `SubscriptionPlanModule`, `SubscriptionPlanSystem`, `UserOnboardingDraft`, `CompanySubscription`, `BillingPaymentAttempt`, `BillingCustomer`, `SubscriptionInvoice`, `BillingPaymentMethod`, `BillingWebhookEvent` |
| Core — `models/core/company.prisma` | `Company`, `CompanyUnit` |
| Core — `models/core/platform.prisma` | `Module`, `ModuleSystem`, `ModuleSystemModule`, `ModuleSystemSidebar`, `PlatformVersion`, `Permission` |
| Core — `models/core/reference.prisma` | `Region`, `Province`, `CityMunicipality`, `Barangay` |
| Core — `models/core/workspace.prisma` | `Membership`, `UserTablePreference`, `MembershipUnitAccess`, `CompanyRole`, `CompanyRolePermission`, `MembershipPermission`, `AuditLog`, `MasterDefaultRole` |
| Books — `models/books/accounting.prisma` | `CashVoucher`, `CashVoucherDetail`, `CashVoucherSourceAllocation`, `DisbursementVoucher`, `DisbursementVoucherDetail`, `DisbursementVoucherSourceAllocation`, `CashAdvance`, `CashAdvanceLiquidationBatch`, `CashAdvanceLiquidationLine`, `CashAdvanceSettlementDocument`, `CashAdvanceDetail`, `PettyCashVoucher`, `PettyCashVoucherDetail`, `PettyCashReplenishment`, `PettyCashReplenishmentDetail`, `PettyCashCountSheet`, `PettyCashCountDenomination`, `PettyCashCountCheck`, `PettyCashCountVoucher`, `RevolvingFund`, `RevolvingFundDetail`, `RevolvingFundReplenishment`, `RevolvingFundReplenishmentDetail`, `RequestForPayment`, `RequestForPaymentDetail`, `BillingInvoice`, `BillingInvoiceDetails`, `Billing`, `BillingDetails`, `BillingStatement`, `BillingStatementDetails`, `JournalVoucher`, `JournalEntryHeader`, `JournalEntryDetail` |
| Books — `models/books/inventory.prisma` | `ItemAttribute`, `ItemAttributeValue`, `ItemCategory`, `Warehouse`, `WarehouseBranch`, `WarehouseAccess`, `UnitOfMeasurement`, `ItemBasicInfo`, `ItemPricing` |
| Books — `models/books/maintenance.prisma` | `ApproverSetup`, `ApproverSetupUser`, `ApprovalRule`, `ApprovalTransaction`, `ApprovalTransactionApprover`, `ModuleField`, `Tax`, `FormSignatorySetup`, `FormSignatoryRow`, `TransactionNumberSequence`, `ChartAccount`, `CompanyAccountMapping`, `DefaultAccount`, `BankAccount`, `ServiceMaintenance`, `Term`, `ProjectMaintenance`, `PaymentType`, `Discount`, `ResponsibilityCenter`, `ResponsibilityCenterClassification`, `ResponsibilityCenterType`, `Party`, `PartyEntityType`, `PartyAddress`, `TaxPostingRule`, `CreditDebitMaintenance`, `CustomizedReportLayout`, `OcrModuleConfig` |
| Books — `models/books/purchasing.prisma` | `PurchaseRequest`, `PurchaseRequestEntry`, `PurchaseOrder`, `PurchaseOrderEntry`, `AccountsPayableVoucher`, `AccountsPayableVoucherDetails`, `AdvancesToSupplier`, `ItemSupplier`, `CreditMemo`, `DebitMemo` |
| Books — `models/books/sales.prisma` | `ServiceInvoice`, `ServiceInvoiceDetails`, `OfficialReceipt`, `OfficialReceiptDetails`, `CollectionReceipt`, `CollectionReceiptDetails`, `AcknowledgementReceipt`, `AcknowledgementReceiptDetails`, `ProvisionalReceipt`, `ProvisionalReceiptDetails`, `SalesInvoice`, `SalesInvoiceDeliveryReceipt`, `SalesQuotation`, `SalesQuotationEntry`, `SalesOrder`, `SalesOrderEntry`, `DeliveryReceipt` |

## 4. Enum ownership inventory

There are 101 enums in total. The location of each enum is shown below.

| Domain / file | Enums |
|---|---|
| Core — `models/core/auth.prisma` | `SystemRole`, `UserStatus`, `AuthProvider`, `VerificationPurpose` |
| Core — `models/core/billing.prisma` | `BillingCycle`, `BillingIntervalUnit`, `SubscriptionUsageMetric`, `BillingProvider`, `BillingMode`, `BillingPaymentPurpose`, `BillingPaymentAttemptStatus`, `BillingApplicationStatus`, `SubscriptionInvoiceStatus`, `SubscriptionPlanScope`, `SubscriptionPlanStatus`, `SubscriptionStatus`, `WebhookProcessingStatus` |
| Core — `models/core/company.prisma` | `CompanyUnitType`, `CompanyStatus`, `TaxpayerType` |
| Core — `models/core/platform.prisma` | `SidebarItemType`, `ModuleCategory` |
| Core — `models/core/reference.prisma` | none |
| Core — `models/core/workspace.prisma` | `MembershipRole`, `MembershipStatus`, `CompanyRoleType`, `AccessScopeLevel`, `MasterDefaultRoleApplicability` |
| Books — `models/books/accounting.prisma` | `CashAdvanceLiquidationStatus`, `CashAdvanceSettlementDocumentPurpose`, `CashAdvanceStatus`, `PettyCashVoucherStatus`, `PettyCashReplenishmentStatus`, `RevolvingFundStatus`, `RevolvingFundReplenishmentStatus`, `RequestForPaymentStatus`, `JournalVoucherStatus`, `CashVoucherStatus`, `DisbursementVoucherStatus` |
| Books — `models/books/inventory.prisma` | `ItemBasicInfoStatus` |
| Books — `models/books/maintenance.prisma` | `TransactionNumberInputMode`, `TransactionNumberStatus`, `ChartAccountLevel`, `ChartAccountType`, `AccountNature`, `ChartAccountStatus`, `ServiceAccountSetupMode`, `ServiceMaintenanceType`, `DefaultAccountUsageType`, `DefaultAccountTemplateType`, `TermType`, `TermDateMode`, `TermStatus`, `ProjectMaintenanceStatus`, `ItemAttributeUsage`, `ItemAttributeStatus`, `ItemAttributeValueStatus`, `ItemCategoryAccountingSetupMode`, `ItemCategoryStatus`, `WarehouseStatus`, `WarehouseBranchAvailabilityMode`, `WarehouseAccessLevel`, `WarehouseAccessPermission`, `WarehouseAccessStatus`, `UnitOfMeasurementQuantityMode`, `UnitOfMeasurementStatus`, `PaymentTypeClassification`, `PaymentTypeStatus`, `BankAccountType`, `DiscountType`, `DiscountValueType`, `DiscountStatus`, `ResponsibilityCenterCategory`, `ResponsibilityCenterFinancialType`, `ResponsibilityCenterTrackingBehavior`, `ResponsibilityCenterStatus`, `PartyClassification`, `TaxStatus`, `PartyType`, `PartyStatus`, `TaxTransactionScope`, `TaxPostingEvent`, `TaxEntrySide`, `TaxAmountSource` |
| Books — `models/books/purchasing.prisma` | `AdvancesToSuppliers`, `AdvancesToSuppliersPaymentType`, `PurchaseRequestStatus`, `PurchaseOrderStatus`, `AccountsPayableVoucherStatus`, `AccountsPayableVoucherPayableType`, `CreditMemoStatus`, `DebitMemoStatus`, `CreditDebitMemoKind`, `CreditDebitMemoStatus` |
| Books — `models/books/sales.prisma` | `ServiceInvoiceStatus`, `OfficialReceiptStatus`, `CollectionReceiptStatus`, `AcknowledgementReceiptStatus`, `ProvisionalReceiptStatus`, `BillingInvoiceStatus`, `BillingStatus`, `BillingStatementStatus` |

## 5. Exact file changes

Created the 11 `.prisma` model files listed above. Updated `prisma/schema.prisma` to retain only its existing generator and datasource blocks. Updated `prisma.config.ts` to point Prisma at the `prisma/` schema directory. Updated `scripts/generate-prisma-if-needed.cjs` to account for the repository's relocated environment guard utilities and to recognize the multi-file schema and the generated client in pnpm's package layout.

Created this assessment document. No `package.json`, lockfile, migration, application source, or environment file was changed.

## 6. Prisma configuration changes

The installed Prisma CLI and client are version 6.19.3. Prisma multi-file schema support is generally available starting in Prisma ORM 6.7. The CLI must receive a schema directory explicitly; `prisma.config.ts` now uses `schema: 'prisma'`. The datasource and generator remain in `prisma/schema.prisma`. Existing migration path (`prisma/migrations`) and seed command (`ts-node prisma/seed.ts`) are unchanged. See the official [Prisma v6 schema location documentation](https://www.prisma.io/docs/orm/v6/prisma-schema/overview/location) and [Prisma v6 config reference](https://www.prisma.io/docs/orm/v6/reference/prisma-config-reference).

The client freshness helper now recursively considers all `.prisma` files and resolves the generated client path through the installed `@prisma/client` package. This was necessary because the previous helper compared only the root schema file, referenced outdated environment utility paths, and assumed a root `node_modules/.prisma/client` location that does not match this pnpm installation. The existing database environment guard remains in place; no database command alias was changed.

## 7. Migration compatibility

All model and enum declarations were moved without changing their declaration text. A normalized before/after comparison found exact equality for all 237 declarations (136 models and 101 enums). The existing `prisma/migrations/` tree was not changed, and no migration, database push, or database operation was run. Therefore, this work changes schema source organization only; it does not propose or apply a database schema change.

The schema still has one datasource. Core-owned models and Books-owned models remain in the same PostgreSQL database with their existing Prisma relations, foreign keys, referential actions, and transaction capabilities.

## 8. Generated client compatibility

The existing `provider = "prisma-client-js"` generator is unchanged, so generated application imports remain `@prisma/client`. The existing guarded `db:generate:local` command generated Prisma Client 6.19.3 successfully using the schema directory. Backend build and TypeScript checks then passed, confirming current application imports compile against the generated client. The freshness helper also recognized the generated client as current on a subsequent check.

## 9. Validation results

| Check | Result |
|---|---|
| Prisma version capability | Prisma CLI / client 6.19.3 supports the selected multi-file schema configuration. |
| Declaration inventory | 136 models + 101 enums = 237 declarations; exact declaration text equality before/after. |
| `corepack pnpm run db:validate:local` | Passed; Prisma reported the schema valid. |
| `corepack pnpm run db:generate:local` | Passed; generated client using Prisma 6.19.3. No database connection was made. |
| Prisma client freshness helper | Passed after generation; reported the client current. |
| `corepack pnpm run build` | Passed. |
| `corepack pnpm run typecheck` | Passed. |
| `corepack pnpm test --runInBand` | Passed: 200 suites, 940 tests. |
| `corepack pnpm run lint:check` | Passed. |
| `git diff --check` | Passed. |

No migration, seed, provisioning, repair, reset, or database write command was executed.

## 10. Deferred cross-database relationships

Cross-domain Prisma relations were intentionally preserved. In particular, Books models continue to relate to Core models such as `Company`, `CompanyUnit`, and `User`, and both domains continue sharing company, user, membership, and authorization references through the current schema. These relations cannot remain cross-database Prisma foreign keys after database separation. A later approved database phase must convert those to logical identifiers in a controlled data and constraint migration, while preserving the existing IDs and tenant scoping.

No Prisma clients or databases were separated in Phase 2.0.

## 11. Next phase recommendation

Review this file split and its ownership assignments, then plan the next database-boundary phase around explicit Core and Books model ownership and relation mapping. Before splitting schemas or generating separate clients, inventory each cross-domain relation and transaction, define ID preservation and reconciliation checks, and establish tested backups and rollback steps. Keep the present single schema/client/database operational until that approved migration plan is ready.

## 12. Final read-only QA review

The final QA compared the effective multi-file schema with the original `prisma/schema.prisma` read from Git `HEAD` (`dcd2709a8b876aebf2ea808786ff30c307178c7a`). The comparison used:

```sh
env DATABASE_URL=postgresql://qa:qa@127.0.0.1:5432/qa \
  DIRECT_URL=postgresql://qa:qa@127.0.0.1:5432/qa \
  corepack pnpm exec prisma migrate diff \
  --from-schema-datamodel /tmp/gr8neo-phase2-pre-change.prisma \
  --to-schema-datamodel prisma \
  --script
```

The two environment values were disposable localhost placeholders required because Prisma config evaluates `env('DATABASE_URL')` and `env('DIRECT_URL')` while loading. `migrate diff` reported `-- This is an empty migration.` The command used two schema sources only; it did not use a database URL as a schema source or connect to a database.

The effective schema and generated client inventory checks both found 136 models and 101 enums. The generated client's embedded `schema.prisma` contains every source model and enum, and the generated `index.d.ts` contains declarations referencing all of them. No names were missing.

Prisma CLI loaded `prisma.config.ts` and reported schema path `prisma`. The configured migrations path remains `prisma/migrations`; that directory exists with 168 migration directories, and tracked migration contents are unchanged from Git `HEAD`. A runtime comparison that reads migration history through Prisma Migrate was intentionally not run: Prisma's `--from-migrations` schema diff requires a shadow database connection. Consequently, migration path configuration and history preservation were verified without claiming a database-backed history scan.

No differences were reported by the schema-to-schema comparison. No application source, Prisma schema declaration, migration, or database record was changed during this final QA review. No migrations, database pushes, seeds, or provisioning commands were run.
