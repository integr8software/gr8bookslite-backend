# GR8 NEO Phase 2.3 — Prisma Service Integration

## 1. Executive summary

**Implemented:** dormant, singleton `CorePrismaService` and `BooksPrismaService` providers, registered and exported by the existing global `PrismaModule`. Each lazily creates its own generated client with the existing domain URL resolver. Added a Core-owned, immutable Books authorization context and focused mocked tests. Existing controllers, services, transactions, and database connections remain on legacy persistence.

**Prepared:** per-service persistence migration maps, query replacement requirements, provisioning recovery design, and Core-owned audit compatibility analysis below.

**Deferred:** production query switching, database creation/cutover, independent transactions, provisioning retries, and audit consistency policy. No PostgreSQL connection or database-writing command was run.

Baseline: branch `gr8neoplatform-refactor`, HEAD `dcd2709a8b876aebf2ea808786ff30c307178c7a`. Existing uncommitted Phase 2.0–2.2 work was preserved. Source code and generated client exports were inspected alongside the Phase 1.4, 1.6, 2.1, and 2.2 reports.

### Exact Phase 2.3 file inventory

Created:

- `src/prisma/core-prisma.service.ts`
- `src/prisma/books-prisma.service.ts`
- `src/prisma/domain-prisma.service.spec.ts`
- `src/core/access/books-context.service.ts`
- `src/core/access/books-context.module.ts`
- `src/core/access/books-context.service.spec.ts`
- `docs/architecture/GR8_NEO_PHASE_2_3_PRISMA_SERVICE_INTEGRATION.md`

Modified:

- `src/prisma/prisma.module.ts`: register/export both dormant domain providers alongside legacy PrismaService.
- `src/core/core.module.ts`: import/export BooksContextModule; retain all existing feature registrations.
- `package.json`: add two Node package `imports` aliases for generated client runtime resolution; no dependency, script alias, or package-manager changes in this phase.
- `scripts/generate-prisma-client.cjs`: retain legacy generation and additionally generate Core then Books using explicit configs and synthetic generation-only URLs; resolve the repository root from the script location. This prepares generated types on fresh installs through the existing postinstall command. It does not connect to a database. Payroll/CRM remain outside automatic generation and Nest registration.

Ignored generated artifacts refreshed: existing `@prisma/client`, `generated/prisma/core`, `generated/prisma/books`, and the active legacy schema projection. No tracked files removed. Other currently dirty files belong to the preceding phases.

## 2. Previous architecture

One modular NestJS application, root AppModule/main/PORT, central local environment, root package manifest and pnpm lockfile. `src/prisma/prisma.service.ts` extends legacy `@prisma/client` and connects in `onModuleInit`. `src/prisma/prisma.module.ts` is global. All active Core/Books queries still use that service or its `Prisma.TransactionClient`.

Phase 2.2 already prepared independent schemas and ignored generated outputs:

| Schema/client | Models | Enums | Runtime business use |
|---|---:|---:|---|
| Active legacy / `@prisma/client` | 136 | 101 | All existing operations |
| Core / `generated/prisma/core` | 37 | 27 | None |
| Books / `generated/prisma/books` | 99 | 74 | None |
| Payroll / `generated/prisma/payroll` | 0 | 0 | None |
| CRM / `generated/prisma/crm` | 0 | 0 | None |

AuditLog belongs to Core under the approved Phase 2.2 decision. The 136 Books-to-Core relation fields are absent only from the independent Books schema; the active legacy schema retains them. This phase does not alter any schema declaration.

## 3. New Prisma provider structure

`CorePrismaService.client` and `BooksPrismaService.client` are typed getters for the corresponding generated PrismaClient. Composition is intentional: extending PrismaClient would construct it during Nest provider creation and make new configuration mandatory at startup.

Both providers:

1. Have no startup hook and create no client in the constructor or at module import time.
2. On first explicit `.client` access, call `domainPrismaClientOptions('core'|'books')`, lazily load the correct generated module, and construct exactly one client instance.
3. Return that cached instance on subsequent access. Native batch and interactive transactions remain available through `.client.$transaction(...)`; their transaction types must come from the matching generated client.
4. Never call `$connect()` automatically. Prisma queries or an explicit future consumer `$connect()` can connect; **no business consumer is added here**.
5. In `onModuleDestroy`, disconnect only an initialized instance. Repeated/concurrent cleanup shares one promise, disconnect failures propagate, and post-shutdown access fails instead of creating another pool.

Example for a future approved consumer, not an active query:

```ts
// await corePrisma.client.$transaction(async (tx) => { /* Core-owned work */ });
// await booksPrisma.client.$transaction(async (tx) => { /* Books-owned work */ });
```

Do not register these classes in individual feature providers arrays or call `new PrismaClient` in feature services. Use the existing global module's exported instances. Lifecycle cleanup runs when Nest closes the module; signal-triggered shutdown still depends on the application's existing shutdown handling, which this phase does not alter.

## 4. NestJS provider registration

`PrismaModule` now provides/exports `[PrismaService, CorePrismaService, BooksPrismaService]` and remains global. AppModule still imports it in the original position. Legacy PrismaService and its initialization hook are unchanged.

`BooksContextModule` imports the existing CompanyAccessResolverModule, EntitlementModule, and PermissionModule; it provides/exports only BooksContextService. CoreModule imports/exports that module. Existing provider classes are reused through their owning modules, without re-declaring them. No BooksModule dependency is introduced, no forwardRef or circular import is added, and no new global guard/interceptor is registered.

Payroll/CRM Prisma services are not created or registered. The health endpoint and all other controller registrations remain unchanged.

## 5. Database URL resolution

Both providers reuse `src/prisma/postgres-url.ts` unchanged. The only external future server input is `POSTGRES_URL`; the fixed domain argument selects `/gr8neo_core` or `/gr8neo_books`. Resolver output is passed directly as Prisma's `datasources.db.url`, without mutating process.env.

The resolver preserves encoded credentials, PostgreSQL query/TLS options, host/port/IPv6; rejects malformed URLs, database paths, fragments, invalid escapes, unknown domains, and query overrides of server/database/credentials. It does not echo credentials in validation errors. Legacy DATABASE_URL/DIRECT_URL are not fallbacks for a domain client. Missing POSTGRES_URL fails on explicit domain client access only, before loading/constructing the client.

Node package imports `#gr8neo/prisma/core` and `#gr8neo/prisma/books` map to the corresponding root `generated/prisma/<domain>/index.js`. Type-only relative imports supply generated types and emit no runtime require. The aliases work from both source and compiled `dist/src/prisma` paths, independent of the shell cwd, and avoid copying generated clients into dist.

**Build/packaging requirement:** generated Core/Books type declarations must exist to compile the new providers. The existing postinstall helper now generates them offline alongside legacy. If install scripts are disabled, run `node scripts/generate-prisma-client.cjs` before build/typecheck. A future deployment that enables the new clients must ship the root package.json plus corresponding generated output/native engine for its target platform; dist alone is insufficient for active domain persistence. Existing deployment workflows are unchanged and dormant providers do not load these runtime modules.

## 6. Core service migration map

All entries below remain on legacy persistence. Future target is CorePrismaService for Core-owned delegates. Books delegates must move behind Books-owned operations, never be accessed through Core's new client. This inventory covers all 17 current `src/core/**/*.service.ts` files referencing PrismaService or legacy TransactionClient. Delegate columns are statically identified direct calls; helpers, relation payloads, and raw SQL require the additional review described below.

| Service source reference | Direct Core models | Direct Books models / boundary work |
|---|---|---|
| `src/core/address/address.service.ts:3` | Barangay, CityMunicipality, Province, Region | None identified in direct calls |
| `src/core/auth/auth.service.ts:33` | AuditLog, AuthSessionHandoff, EmailVerificationCode, Membership, User, UserAuthIdentity | Party |
| `src/core/billing/billing.service.ts:22` | BillingCustomer, BillingPaymentAttempt, BillingPaymentMethod, Company, CompanySubscription, Membership, SubscriptionInvoice, SubscriptionPlan, SubscriptionPlanPrice, User, UserOnboardingDraft | None identified in direct calls |
| `src/core/billing/services/billing-payment-application.service.ts:11` | BillingPaymentAttempt, Company, CompanySubscription, UserOnboardingDraft | None identified in direct calls |
| `src/core/billing/services/paymongo-webhook.service.ts:13` | BillingPaymentAttempt, BillingWebhookEvent, CompanySubscription, SubscriptionInvoice | None identified in direct calls |
| `src/core/company/branch-roles/branch-roles.service.ts:7` | CompanyRole, CompanyRolePermission, CompanyUnit, Membership, Permission | None identified in direct calls |
| `src/core/company/branch-users/branch-users.service.ts:5` | CompanyRole, CompanyUnit, Membership, MembershipUnitAccess | None identified in direct calls |
| `src/core/dashboard/dashboard.service.ts:5` | Company, Membership | None identified in direct calls |
| `src/core/master/default-roles/master-default-roles.service.ts:3` | Company, MasterDefaultRole, ModuleSystem | None identified in direct calls |
| `src/core/master/module-systems/module-systems.service.ts:3` | Module, ModuleSystem, ModuleSystemModule, ModuleSystemSidebar | None identified in direct calls |
| `src/core/master/plan-and-packages/master-plan-and-packages.service.ts:3` | ModuleSystem, SubscriptionPlan | None identified in direct calls |
| `src/core/onboarding/onboarding.service.ts:19` | Company, CompanySubscription, CompanyUnit, Membership, SubscriptionPlan, User, UserOnboardingDraft | None identified in direct calls |
| `src/core/table-preferences/table-preferences.service.ts:4` | UserTablePreference | None identified in direct calls |
| `src/core/users/users.service.ts:8` | User, UserAuthIdentity | None identified in direct calls |
| `src/core/workspace/audit-logs/workspace-audit-logs.service.ts:5` | AuditLog, Company, Membership | None identified in direct calls |
| `src/core/workspace/companies/workspace-companies.service.ts:19` | BillingCustomer, BillingPaymentAttempt, BillingPaymentMethod, Company, CompanySubscription, CompanyUnit, Membership, SubscriptionInvoice, User | BankAccount, ChartAccount, CreditDebitMaintenance, DefaultAccount, Discount, ItemAttribute, ItemCategory, PaymentType, ResponsibilityCenter, ServiceMaintenance, Term, UnitOfMeasurement, Warehouse |
| `src/core/workspace/users/workspace-users.service.ts:21` | Company, CompanyUnit, Membership, MembershipUnitAccess, User, UserAuthIdentity | Party |

Important exceptions before changing injections:

- `src/core/auth/auth.service.ts:getProfile` reads the current company's employee Party (`party.findFirst`, around line 844). Keep authentication/token behavior; obtain that optional Books profile via a Books service and preserve response shape when ready.
- `src/core/workspace/companies/workspace-companies.service.ts:create`, `update`, and `cleanupProvisionedCompany` span identity/billing and Books defaults/deletion. Cleanup around line 1004 directly deletes thirteen Books model types as well as Core records. It cannot be ported by changing only the injected class.
- `src/core/onboarding/onboarding.service.ts:saveCompanyDetails` calls Books initialization inside the legacy transaction, even though direct delegate scanning shows only Core calls. `complete` has distinct activation prerequisites.
- `src/core/workspace/users/workspace-users.service.ts:create/update/syncEmployeeParties` shares Core identity/membership and Books Party writes. `findAvailableEmployeeParties` also reads Books directly.
- Core company-unit inverse Books relations used in include/select payloads must be replaced explicitly; the independent Core schema no longer has them.
- Shared authorization services under `src/common/access/` (CompanyAccessResolver, EntitlementService), audit-user lookup helpers, audit-trail storage access, and storage-related consumers are outside the `src/core` filename inventory. Their Core delegates also need deliberate Core migration, with generated-type imports changed alongside injections. Pure permission/sidebar computations can remain reusable.

### Persistence consumers outside the domain service trees

| Source | Future ownership / boundary |
|---|---|
| `src/common/access/company-access/company-access-resolver.service.ts` | Core user/membership/company/subscription/unit authority; preserve its existing authorization rules. |
| `src/common/access/entitlements/entitlement.service.ts` | Core subscription/module lookups; pure entitlement calculations remain reusable. |
| `src/common/currency/company-currency.service.ts` | Core company currency/profile validation; supply verified currency context to Books. |
| `src/common/utils/module-access.util.ts` | Core membership/admin checks; cannot accept a Books client after separation. |
| `src/common/utils/audit-trail.util.ts` | Split storage access by approved owner: Core audit reads/writes, Books approval reads plus Core user enrichment; atomic-write decision remains open. |
| `src/common/utils/tax.util.ts` | Books tax persistence despite its common location; migrate its transaction types with Books callers. |
| `src/shared/health/health.controller.ts` | Existing legacy database readiness remains unchanged. Future multi-database readiness must be explicitly enabled and must not connect dormant domains now. |

`src/storage` has no direct PrismaService/TransactionClient reference in the inspected source. The narrower audit-user helper uses an interface rather than PrismaService and still needs Core-backed lookup resolution as described in section 8.

## 7. Books service migration map

All 88 files below currently reference PrismaService or legacy TransactionClient. Future Books-owned reads/writes target BooksPrismaService, while Core delegates become explicit Core authorization/catalog/profile lookup calls. A row without direct Core calls is **not** proof of readiness: shared access/audit/numbering helpers and include constants still couple it to legacy persistence. Transaction helper files outside `.service.ts`, seeders, include definitions, and mappers are covered in sections 8–11.

| Service source reference | Direct Books models | Direct Core models requiring a separate boundary |
|---|---|---|
| `src/books/accounts-payable/accounts-payable-voucher/accounts-payable-voucher.service.ts:32` | AccountsPayableVoucher, AccountsPayableVoucherDetails, ChartAccount, JournalEntryHeader, Party, PurchaseOrder, ResponsibilityCenter, Term | AuditLog, CompanyUnit, Membership |
| `src/books/accounts-payable/accounts-payable-voucher/copy-from/accounts-payable-voucher-copy-source.service.ts:13` | AccountsPayableVoucher, CashVoucherSourceAllocation, DisbursementVoucherSourceAllocation | None identified in direct calls |
| `src/books/accounts-payable/accounts-payable-voucher/services/accounts-payable-voucher-lookup.service.ts:7` | ChartAccount, DefaultAccount, Party, ResponsibilityCenter, Term | None identified in direct calls |
| `src/books/cash-disbursement/advances-to-suppliers/advances-to-suppliers.service.ts:22` | AdvancesToSupplier, ApprovalRule, CashVoucherDetail, ChartAccount, DefaultAccount, DisbursementVoucherDetail, Party, ProjectMaintenance, PurchaseOrder, ResponsibilityCenter | CompanyUnit |
| `src/books/cash-disbursement/advances-to-suppliers/copy-from/advance-to-supplier-copy-source.service.ts:10` | AdvancesToSupplier, CashVoucherDetail, DisbursementVoucherDetail | None identified in direct calls |
| `src/books/cash-disbursement/cash-advance/cash-advance-settlement.service.ts:18` | AcknowledgementReceipt, CashAdvance, CashAdvanceDetail, CashAdvanceLiquidationBatch, CashAdvanceLiquidationLine, CashAdvanceSettlementDocument, CashVoucher, ChartAccount, DisbursementVoucher, JournalEntryHeader | AuditLog |
| `src/books/cash-disbursement/cash-advance/cash-advance.service.ts:14` | ApprovalRule, CashAdvance, CashAdvanceDetail, CashVoucherDetail, ChartAccount, DefaultAccount, DisbursementVoucherDetail, Party, ProjectMaintenance, ResponsibilityCenter | AuditLog, CompanyUnit |
| `src/books/cash-disbursement/cash-advance/copy-from/cash-advance-copy-source.service.ts:13` | CashAdvanceDetail, CashVoucherDetail, DisbursementVoucherDetail | None identified in direct calls |
| `src/books/cash-disbursement/cash-voucher/cash-voucher.service.ts:28` | ApprovalRule, CashVoucher, CashVoucherDetail, CashVoucherSourceAllocation, ChartAccount, CompanyAccountMapping, DefaultAccount, JournalEntryHeader, Party, ProjectMaintenance, ResponsibilityCenter, ServiceMaintenance | CompanyUnit, Membership |
| `src/books/cash-disbursement/count-sheet/count-sheet.service.ts:11` | BankAccount, PettyCashCountCheck, PettyCashCountDenomination, PettyCashCountSheet, PettyCashCountVoucher, PettyCashVoucher, RevolvingFund | CompanyUnit, User |
| `src/books/cash-disbursement/disbursement-voucher/disbursement-voucher.service.ts:29` | ApprovalRule, ChartAccount, DefaultAccount, DisbursementVoucher, DisbursementVoucherDetail, DisbursementVoucherSourceAllocation, JournalEntryHeader, Party, ProjectMaintenance, ResponsibilityCenter, ServiceMaintenance | CompanyUnit, Membership |
| `src/books/cash-disbursement/petty-cash-replenishment/copy-from/petty-cash-replenishment-copy-source.service.ts:12` | CashVoucherDetail, DisbursementVoucherDetail, PettyCashReplenishment | None identified in direct calls |
| `src/books/cash-disbursement/petty-cash-replenishment/petty-cash-replenishment.service.ts:26` | ApprovalRule, CashVoucherDetail, DefaultAccount, DisbursementVoucherDetail, Party, PettyCashReplenishment, PettyCashReplenishmentDetail, PettyCashVoucher, ProjectMaintenance, ResponsibilityCenter | AuditLog, CompanyUnit |
| `src/books/cash-disbursement/petty-cash-voucher/petty-cash-voucher.service.ts:24` | ApprovalRule, DefaultAccount, Party, PettyCashReplenishmentDetail, PettyCashVoucher, PettyCashVoucherDetail, ProjectMaintenance, ResponsibilityCenter | AuditLog, CompanyUnit |
| `src/books/cash-disbursement/request-for-payment/request-for-payment.service.ts:12` | ApprovalRule, ProjectMaintenance, RequestForPayment, RequestForPaymentDetail | CompanyUnit |
| `src/books/cash-disbursement/revolving-fund/revolving-fund.service.ts:33` | ApprovalRule, DefaultAccount, Party, ProjectMaintenance, ResponsibilityCenter, RevolvingFund, RevolvingFundDetail, RevolvingFundReplenishmentDetail | CompanyUnit |
| `src/books/cash-disbursement/revolving-fund-replenishment/copy-from/revolving-fund-replenishment-copy-source.service.ts:12` | CashVoucherDetail, DisbursementVoucherDetail, RevolvingFund, RevolvingFundReplenishment | None identified in direct calls |
| `src/books/cash-disbursement/revolving-fund-replenishment/revolving-fund-replenishment.service.ts:24` | ApprovalRule, CashVoucherDetail, DefaultAccount, DisbursementVoucherDetail, Party, ProjectMaintenance, ResponsibilityCenter, RevolvingFund, RevolvingFundReplenishment, RevolvingFundReplenishmentDetail | CompanyUnit |
| `src/books/cash-receipt/acknowledgement-receipt/acknowledgement-receipt.service.ts:26` | AcknowledgementReceipt, AcknowledgementReceiptDetails, ChartAccount, JournalEntryHeader, Party, PaymentType, ResponsibilityCenter | CompanyUnit, Membership |
| `src/books/cash-receipt/collection-receipt/collection-receipt.service.ts:26` | ApprovalTransaction, ChartAccount, CollectionReceipt, CollectionReceiptDetails, JournalEntryHeader, Party, PaymentType, ResponsibilityCenter | AuditLog, CompanyUnit, Membership |
| `src/books/cash-receipt/collection-receipt/copy-from/collection-receipt-copy-source.service.ts:11` | Billing, BillingInvoice, BillingStatement, DeliveryReceipt, SalesInvoice, SalesOrder, SalesQuotation | CompanyUnit |
| `src/books/cash-receipt/official-receipt/official-receipt.service.ts:26` | ChartAccount, JournalEntryHeader, OfficialReceipt, OfficialReceiptDetails, Party, PaymentType, ResponsibilityCenter | CompanyUnit, Membership |
| `src/books/cash-receipt/provisional-receipt/provisional-receipt.service.ts:26` | ChartAccount, JournalEntryHeader, Party, PaymentType, ProvisionalReceipt, ProvisionalReceiptDetails, ResponsibilityCenter | CompanyUnit, Membership |
| `src/books/company-provisioning/books-company-provisioning.service.ts:44` | Party, TransactionNumberSequence | None identified in direct calls |
| `src/books/general-journal/credit-memo/credit-memo.service.ts:12` | ChartAccount, CreditMemo, JournalEntryHeader, Party, ProjectMaintenance, ResponsibilityCenter | CompanyUnit |
| `src/books/general-journal/credit-memo/services/credit-memo-lookup.service.ts:7` | Tax | None identified in direct calls |
| `src/books/general-journal/debit-memo/debit-memo.service.ts:12` | ChartAccount, DebitMemo, JournalEntryHeader, Party, ProjectMaintenance, ResponsibilityCenter | CompanyUnit |
| `src/books/general-journal/debit-memo/services/debit-memo-lookup.service.ts:7` | Tax | None identified in direct calls |
| `src/books/general-journal/journal-voucher/copy-from/journal-voucher-copy-source.service.ts:17` | AccountsPayableVoucherDetails, AcknowledgementReceiptDetails, CashVoucherDetail, DisbursementVoucherDetail, JournalEntryDetail, JournalEntryHeader, OfficialReceiptDetails | None identified in direct calls |
| `src/books/general-journal/journal-voucher/journal-voucher.service.ts:24` | ChartAccount, JournalEntryHeader, JournalVoucher, Party, ResponsibilityCenter | CompanyUnit |
| `src/books/general-journal/journal-voucher/services/journal-voucher-lookup.service.ts:7` | DefaultAccount, ServiceMaintenance, Tax | None identified in direct calls |
| `src/books/inventory/delivery-receipt/delivery-receipt.service.ts:6` | DeliveryReceipt, Party, PartyAddress, ProjectMaintenance, ResponsibilityCenter, SalesOrder, Term, Warehouse | CompanyUnit |
| `src/books/maintenance/bank-masterfile/bank-masterfile.service.ts:9` | BankAccount, ChartAccount | None identified in direct calls |
| `src/books/maintenance/bank-masterfile/lookups/bank-masterfile-lookup.service.ts:5` | BankAccount | None identified in direct calls |
| `src/books/maintenance/bank-masterfile/services/bank-masterfile-support.service.ts:5` | BankAccount, ChartAccount | None identified in direct calls |
| `src/books/maintenance/chart-of-accounts/chart-of-accounts.service.ts:7` | BankAccount, ChartAccount | None identified in direct calls |
| `src/books/maintenance/chart-of-accounts/lookups/chart-of-accounts-lookup.service.ts:5` | ChartAccount | None identified in direct calls |
| `src/books/maintenance/chart-of-accounts/services/chart-account-bank-sync.service.ts:5` | Via helpers / no direct delegate identified | None identified in direct calls |
| `src/books/maintenance/collection-type/collection-type.service.ts:11` | ChartAccount, DefaultAccount | None identified in direct calls |
| `src/books/maintenance/collection-type/lookups/collection-type-lookup.service.ts:7` | DefaultAccount | None identified in direct calls |
| `src/books/maintenance/credit-debit-maintenance/credit-debit-maintenance.service.ts:3` | CreditDebitMaintenance | None identified in direct calls |
| `src/books/maintenance/disbursement-type/disbursement-type.service.ts:11` | ChartAccount, DefaultAccount | None identified in direct calls |
| `src/books/maintenance/disbursement-type/lookups/disbursement-type-lookup.service.ts:7` | DefaultAccount | None identified in direct calls |
| `src/books/maintenance/discount-maintenance/discount-maintenance.service.ts:8` | Discount | None identified in direct calls |
| `src/books/maintenance/discount-maintenance/lookups/discount-lookup.service.ts:4` | Discount | None identified in direct calls |
| `src/books/maintenance/form-signatories/form-signatories.service.ts:9` | FormSignatoryRow, FormSignatorySetup | CompanyUnit, Module |
| `src/books/maintenance/form-signatories/lookups/form-signatories-lookup.service.ts:7` | Via helpers / no direct delegate identified | CompanyUnit |
| `src/books/maintenance/item-category/item-category.service.ts:8` | ItemCategory | None identified in direct calls |
| `src/books/maintenance/item-category/lookups/item-category-lookup.service.ts:4` | ItemCategory | None identified in direct calls |
| `src/books/maintenance/item-variations/item-variations.service.ts:13` | ItemAttribute, ItemAttributeValue | None identified in direct calls |
| `src/books/maintenance/item-variations/lookups/item-variations-lookup.service.ts:4` | ItemAttribute | None identified in direct calls |
| `src/books/maintenance/items/items.service.ts:10` | ItemBasicInfo, ItemCategory, ItemPricing, Party, ResponsibilityCenter, TransactionNumberSequence, UnitOfMeasurement | None identified in direct calls |
| `src/books/maintenance/items/lookups/items-lookup.service.ts:5` | ItemBasicInfo | None identified in direct calls |
| `src/books/maintenance/party-maintenance/lookups/party-lookup.service.ts:7` | CashAdvanceDetail, Party | None identified in direct calls |
| `src/books/maintenance/party-maintenance/party-maintenance.service.ts:16` | BankAccount, ChartAccount, DefaultAccount, Party, PartyAddress, PartyEntityType, PaymentType, ResponsibilityCenter, Tax, Term | CompanyUnit |
| `src/books/maintenance/payment-type-maintenance/lookups/payment-type-lookup.service.ts:4` | PaymentType | None identified in direct calls |
| `src/books/maintenance/payment-type-maintenance/payment-type-maintenance.service.ts:8` | PaymentType | None identified in direct calls |
| `src/books/maintenance/project-maintenance/lookups/project-maintenance-lookup.service.ts:5` | ProjectMaintenance | None identified in direct calls |
| `src/books/maintenance/project-maintenance/project-maintenance.service.ts:11` | ProjectMaintenance | None identified in direct calls |
| `src/books/maintenance/responsibility-center/lookups/responsibility-center-lookup.service.ts:5` | ResponsibilityCenter | None identified in direct calls |
| `src/books/maintenance/responsibility-center/responsibility-center.service.ts:8` | ResponsibilityCenter, ResponsibilityCenterClassification, ResponsibilityCenterType | None identified in direct calls |
| `src/books/maintenance/services-maintenance/lookups/services-lookup.service.ts:5` | ChartAccount, ServiceMaintenance | None identified in direct calls |
| `src/books/maintenance/services-maintenance/services-maintenance.service.ts:16` | ChartAccount, ServiceMaintenance | None identified in direct calls |
| `src/books/maintenance/terms-maintenance/lookups/terms-lookup.service.ts:4` | Term | None identified in direct calls |
| `src/books/maintenance/terms-maintenance/terms-maintenance.service.ts:8` | Term | None identified in direct calls |
| `src/books/maintenance/unit-of-measurement/lookups/unit-of-measurement-lookup.service.ts:4` | UnitOfMeasurement | None identified in direct calls |
| `src/books/maintenance/unit-of-measurement/unit-of-measurement.service.ts:8` | UnitOfMeasurement | None identified in direct calls |
| `src/books/maintenance/warehouse-access/lookups/warehouse-access-lookup.service.ts:7` | Via helpers / no direct delegate identified | CompanyUnit, Membership |
| `src/books/maintenance/warehouse-access/warehouse-access.service.ts:8` | Warehouse, WarehouseAccess | CompanyUnit, Membership |
| `src/books/maintenance/warehouse-maintenance/lookups/warehouse-lookup.service.ts:4` | Warehouse | None identified in direct calls |
| `src/books/maintenance/warehouse-maintenance/warehouse-maintenance.service.ts:9` | Warehouse, WarehouseBranch | CompanyUnit |
| `src/books/ocr/ocr.service.ts:5` | Via helpers / no direct delegate identified | None identified in direct calls |
| `src/books/purchasing/purchase-order/purchase-order.service.ts:13` | AdvancesToSupplier, ApprovalRule, ApprovalTransaction, Party, ProjectMaintenance, PurchaseOrder, PurchaseOrderEntry, PurchaseRequest, PurchaseRequestEntry, ResponsibilityCenter, ServiceMaintenance, Term | AuditLog, CompanyUnit |
| `src/books/purchasing/purchase-request/purchase-request.service.ts:17` | ApprovalRule, ApprovalTransaction, Party, ProjectMaintenance, PurchaseOrderEntry, PurchaseRequest, PurchaseRequestEntry, ResponsibilityCenter, ServiceMaintenance | AuditLog, CompanyUnit |
| `src/books/sales/billing/billing.service.ts:26` | ApprovalTransaction, Billing, BillingDetails, ChartAccount, JournalEntryHeader, Party, ResponsibilityCenter, Term | AuditLog, CompanyUnit, Membership |
| `src/books/sales/billing-invoice/billing-invoice.service.ts:26` | ApprovalTransaction, BillingInvoice, BillingInvoiceDetails, ChartAccount, JournalEntryHeader, Party, ResponsibilityCenter, Term | AuditLog, CompanyUnit, Membership |
| `src/books/sales/billing-statement/billing-statement.service.ts:26` | ApprovalTransaction, BillingStatement, BillingStatementDetails, ChartAccount, JournalEntryHeader, Party, ResponsibilityCenter, Term | AuditLog, CompanyUnit, Membership |
| `src/books/sales/sales-invoice/sales-invoice.service.ts:6` | ApprovalTransaction, DeliveryReceipt, Party, PartyAddress, ProjectMaintenance, ResponsibilityCenter, SalesInvoice, SalesInvoiceDeliveryReceipt, Term | AuditLog, CompanyUnit |
| `src/books/sales/sales-order/sales-order.service.ts:7` | Discount, SalesOrder, SalesOrderEntry | CompanyUnit |
| `src/books/sales/sales-quotation/sales-quotation.service.ts:7` | Discount, SalesQuotation, SalesQuotationEntry | CompanyUnit |
| `src/books/sales/service-invoice/service-invoice.service.ts:26` | ApprovalTransaction, ChartAccount, JournalEntryHeader, Party, ResponsibilityCenter, ServiceInvoice, ServiceInvoiceDetails, Term | AuditLog, CompanyUnit, Membership |
| `src/books/system-administration/approval-management/approval-management.service.ts:24` | AccountsPayableVoucher, AcknowledgementReceipt, AdvancesToSupplier, ApprovalRule, ApprovalTransaction, ApprovalTransactionApprover, ApproverSetup, Billing, BillingInvoice, BillingStatement, CashAdvance, CashAdvanceDetail, CashVoucher, CollectionReceipt, DeliveryReceipt, DisbursementVoucher, JournalEntryHeader, JournalVoucher, OfficialReceipt, PettyCashReplenishment, PettyCashVoucher, ProvisionalReceipt, PurchaseOrder, PurchaseRequest, RevolvingFund, RevolvingFundReplenishment, SalesInvoice, SalesOrder, SalesQuotation, ServiceInvoice | AuditLog, Module, User |
| `src/books/system-administration/approver-setups/approver-setups.service.ts:4` | ApprovalRule, ApproverSetup, ApproverSetupUser | Module, User |
| `src/books/system-administration/customized-reports/customized-reports.service.ts:5` | AccountsPayableVoucher, AdvancesToSupplier, CashAdvance, CashVoucher, CustomizedReportLayout, DisbursementVoucher, JournalEntryHeader, Party, PettyCashCountSheet, PettyCashReplenishment, PettyCashVoucher, PurchaseOrder, PurchaseRequest, RequestForPayment, RevolvingFund, RevolvingFundReplenishment | CompanyUnit |
| `src/books/system-administration/field-management/field-management.service.ts:3` | ModuleField | Module |
| `src/books/system-administration/ocr-maintenance/ocr-maintenance.service.ts:6` | OcrModuleConfig | None identified in direct calls |
| `src/books/system-administration/transaction-number-sequences/transaction-number-sequences.service.ts:5` | TransactionNumberSequence | CompanyUnit, Membership, Module |
| `src/books/tax/tax.service.ts:5` | CompanyAccountMapping, Tax | Membership |

## 8. Cross-domain query dependencies

### Required query replacements (prepared, none activated)

| Current query/behavior | Concrete source | Exact future replacement requirement |
|---|---|---|
| Company membership lookup in Books access helpers | `src/common/utils/module-access.util.ts:ensureActiveCompanyAccess`, many Books service entry points | Obtain membership/company/subscription verification through Core; use its verified companyId for every Books where/create. A Books client cannot query membership. Do not treat raw DTO companyId as authorization. |
| CompanyUnit existence/activity/company checks | PurchaseRequest/PurchaseOrder `resolveBranchUnitId`, SalesOrder/SalesQuotation branch resolution, SalesInvoice branch validation, JournalVoucher and cash/disbursement services; full direct-call inventory below | Core validates the unit against company and access scope; use scalar branchUnitId in Books filters. Preserve existing endpoint-specific activity/branch restrictions and super-admin behavior during a separately approved switch. |
| Numbering `where.module.code/isActive`, `where.branchUnit.companyId/isActive`, `include.module.select.code` | `src/books/system-administration/transaction-number-sequences/services/transaction-number-sequence-generator.service.ts:findTransactionNumberForCompanyBranch`, sequence scope/default creation; `BooksCompanyProvisioningService:resolvePartyNumberingSource` | Resolve active Core Module to logical moduleId and authorized branch IDs first. Filter Books sequences by scalar moduleId and branchUnitId/in. Carry moduleCode from Core when mapping DTOs. Keep current Books-local sequence allocation and transaction locking/number checks together; no number allocation retry without uniqueness/race tests. |
| `include: {company:true, branchUnit:true}` and report field access | `src/books/cash-disbursement/*/prisma/*.include.ts`; `src/books/system-administration/customized-reports/customized-reports.service.ts` | Select scalar IDs and Books-local data, then batch lookup Core company/unit profile fields in process. Reconstruct the current response/report object, including company name/address/TIN/currency/logo and branch name. Decide current vs historical profile semantics before changing reporting. |
| FormSignatorySetup `unit:true, module:true`; Warehouse branches include/orderBy unit.name | `src/books/maintenance/form-signatories/prisma/form-signatory.include.ts`; `src/books/maintenance/warehouse-maintenance/prisma/warehouse-maintenance.include.ts` | Batch Core units/modules by logical IDs and reconstruct existing DTO fields. Warehouse ordering must be performed with the Core names **before pagination**, or replaced with an explicitly approved query strategy; sorting only one returned page changes behavior. |
| WarehouseAccess `include.user {id,name,email}`; approver `include.user.name` | `src/books/maintenance/warehouse-access/prisma/warehouse-access.include.ts`; `src/books/system-administration/approver-setups/approver-setups.service.ts`; approval-management includes around lines 2350/2629; collection receipt approval history | Keep Books userId scalar. Core validates target user membership/activity as existing policy requires, then batch enrich names/email. Preserve names, null fallbacks, pagination, and approver sequence in existing responses. |
| Module/ModuleField/Permission lookups for Books administration | field-management, approver-setups, approval-management, transaction-number-sequences, form-signatories | Core owns catalog identity/field metadata and permission access. Keep Books approval/numbering/configuration writes in Books transactions; validate Core IDs before write. Field-management is mixed persistence, not a blind service injection replacement. |
| Audit-user name enrichment | `src/common/utils/audit-user.util.ts:resolveAuditUserNames`, maintenance and transaction mappers | Supply a Core-owned user lookup implementation; keep batched distinct-ID lookup and system-generated/unknown display conventions. Do not pass BooksPrismaService as a user lookup client. |
| Audit history reads with actorUser relation | `src/common/utils/audit-trail.util.ts:getAuditTrail/getApprovalHistory`; Books direct audit queries | AuditLog and actorUser remain Core-local. Read audit events through Core, but approval rows through Books plus Core user enrichment. Preserve API result fields and ordering. Atomic audit writes remain a blocker (section 11). |
| Nested local create/update/deleteMany: Party addresses, transaction detail rows, approval approvers, setup rows | PartyMaintenance.create and complete Books feature write paths | Retain nested writes to Books-local models. Retain scalar company/user/unit/module IDs and enforce authorization/existence through Core before writes. Change Prisma types to Books generated types only after incompatible cross-domain includes are removed. |
| Cross-domain `connect`, `disconnect`, `connectOrCreate` | Search of current non-test `src/books/**/*.ts` | No such operation tokens were found in the inspected Books source. There is no cross-domain nested connect/disconnect to rewrite in that source today. This does not assert that Core/bootstrap scripts have no nested writes. If introduced, replace cross-domain connect with validated scalar IDs, retaining all local nested writes. |
| Employee-party seeding reads Core User and CompanyUnit | `src/books/maintenance/party-maintenance/seed/user-party.seed.ts`, `company-party.seed.ts`; warehouse default seeder | Pass Core-verified user/company/unit profile values to Books-owned operations. Preserve existing party matching, links, codes, and transaction order. Do not call a Core client from inside a purportedly atomic Books transaction and claim cross-database atomicity. |

### Direct Core delegate operations in Books source

The following static inventory records every literal `this.prisma|prisma|tx|db|client.<Core delegate>.<operation>(...)` occurrence in non-test Books TypeScript. It includes helper and seed files, not only services. Shared helper indirection and relation include/select/filter constants are additional dependencies; this list is not a dynamic trace.

| Source | Core operation | Required future boundary |
|---|---|---|
| `src/books/accounts-payable/accounts-payable-voucher/accounts-payable-voucher.service.ts:468` | `AuditLog.create` | Core audit read/write policy; retain current transaction until approved |
| `src/books/accounts-payable/accounts-payable-voucher/accounts-payable-voucher.service.ts:1267` | `CompanyUnit.findFirst` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/accounts-payable/accounts-payable-voucher/accounts-payable-voucher.service.ts:1492` | `Membership.findUnique` | Core-owned lookup/authorization operation |
| `src/books/cash-disbursement/advances-to-suppliers/advances-to-suppliers.service.ts:774` | `CompanyUnit.findFirst` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/cash-disbursement/cash-advance/cash-advance-settlement.service.ts:90` | `AuditLog.create` | Core audit read/write policy; retain current transaction until approved |
| `src/books/cash-disbursement/cash-advance/cash-advance.service.ts:155` | `AuditLog.findMany` | Core audit read/write policy; retain current transaction until approved |
| `src/books/cash-disbursement/cash-advance/cash-advance.service.ts:161` | `AuditLog.count` | Core audit read/write policy; retain current transaction until approved |
| `src/books/cash-disbursement/cash-advance/cash-advance.service.ts:847` | `CompanyUnit.findFirst` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/cash-disbursement/cash-voucher/cash-voucher.service.ts:1619` | `CompanyUnit.findFirst` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/cash-disbursement/cash-voucher/cash-voucher.service.ts:1784` | `Membership.findUnique` | Core-owned lookup/authorization operation |
| `src/books/cash-disbursement/count-sheet/count-sheet.service.ts:227` | `User.findMany` | Core identity/profile/member validation and enrichment |
| `src/books/cash-disbursement/count-sheet/count-sheet.service.ts:605` | `CompanyUnit.findFirst` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/cash-disbursement/disbursement-voucher/disbursement-voucher.service.ts:1573` | `CompanyUnit.findFirst` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/cash-disbursement/disbursement-voucher/disbursement-voucher.service.ts:1747` | `Membership.findUnique` | Core-owned lookup/authorization operation |
| `src/books/cash-disbursement/petty-cash-replenishment/petty-cash-replenishment.service.ts:205` | `AuditLog.findMany` | Core audit read/write policy; retain current transaction until approved |
| `src/books/cash-disbursement/petty-cash-replenishment/petty-cash-replenishment.service.ts:1163` | `CompanyUnit.findFirst` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/cash-disbursement/petty-cash-voucher/petty-cash-voucher.service.ts:186` | `AuditLog.findMany` | Core audit read/write policy; retain current transaction until approved |
| `src/books/cash-disbursement/petty-cash-voucher/petty-cash-voucher.service.ts:1037` | `CompanyUnit.findFirst` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/cash-disbursement/request-for-payment/request-for-payment.service.ts:504` | `CompanyUnit.findFirst` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/cash-disbursement/revolving-fund/revolving-fund.service.ts:1365` | `CompanyUnit.findFirst` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/cash-disbursement/revolving-fund-replenishment/revolving-fund-replenishment.service.ts:971` | `CompanyUnit.findFirst` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/cash-receipt/acknowledgement-receipt/acknowledgement-receipt.service.ts:900` | `CompanyUnit.findFirst` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/cash-receipt/acknowledgement-receipt/acknowledgement-receipt.service.ts:1057` | `Membership.findUnique` | Core-owned lookup/authorization operation |
| `src/books/cash-receipt/collection-receipt/collection-receipt.service.ts:151` | `AuditLog.findMany` | Core audit read/write policy; retain current transaction until approved |
| `src/books/cash-receipt/collection-receipt/collection-receipt.service.ts:905` | `CompanyUnit.findFirst` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/cash-receipt/collection-receipt/collection-receipt.service.ts:1051` | `Membership.findUnique` | Core-owned lookup/authorization operation |
| `src/books/cash-receipt/collection-receipt/copy-from/collection-receipt-copy-source.service.ts:349` | `CompanyUnit.findFirst` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/cash-receipt/collection-receipt/copy-from/collection-receipt-copy-source.service.ts:358` | `CompanyUnit.findFirst` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/cash-receipt/official-receipt/official-receipt.service.ts:884` | `CompanyUnit.findFirst` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/cash-receipt/official-receipt/official-receipt.service.ts:1033` | `Membership.findUnique` | Core-owned lookup/authorization operation |
| `src/books/cash-receipt/provisional-receipt/provisional-receipt.service.ts:863` | `CompanyUnit.findFirst` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/cash-receipt/provisional-receipt/provisional-receipt.service.ts:1012` | `Membership.findUnique` | Core-owned lookup/authorization operation |
| `src/books/general-journal/credit-memo/credit-memo.service.ts:570` | `CompanyUnit.findFirst` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/general-journal/credit-memo/credit-memo.service.ts:576` | `CompanyUnit.findFirst` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/general-journal/credit-memo/credit-memo.service.ts:582` | `CompanyUnit.findFirst` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/general-journal/debit-memo/debit-memo.service.ts:570` | `CompanyUnit.findFirst` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/general-journal/debit-memo/debit-memo.service.ts:576` | `CompanyUnit.findFirst` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/general-journal/debit-memo/debit-memo.service.ts:582` | `CompanyUnit.findFirst` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/general-journal/journal-voucher/journal-voucher.service.ts:927` | `CompanyUnit.findFirst` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/inventory/delivery-receipt/delivery-receipt.service.ts:147` | `CompanyUnit.findFirst` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/maintenance/form-signatories/form-signatories.service.ts:86` | `CompanyUnit.findMany` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/maintenance/form-signatories/form-signatories.service.ts:151` | `Module.findMany` | Core catalog lookup/update contract |
| `src/books/maintenance/form-signatories/form-signatories.service.ts:449` | `Module.findUnique` | Core catalog lookup/update contract |
| `src/books/maintenance/form-signatories/form-signatories.service.ts:488` | `CompanyUnit.findFirst` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/maintenance/form-signatories/lookups/form-signatories-lookup.service.ts:29` | `CompanyUnit.findMany` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/maintenance/party-maintenance/party-maintenance.service.ts:744` | `CompanyUnit.findFirst` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/maintenance/party-maintenance/seed/company-party.seed.ts:39` | `CompanyUnit.findFirst` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/maintenance/party-maintenance/seed/user-party.seed.ts:9` | `User.findUniqueOrThrow` | Core identity/profile/member validation and enrichment |
| `src/books/maintenance/warehouse-access/lookups/warehouse-access-lookup.service.ts:27` | `Membership.findMany` | Core-owned lookup/authorization operation |
| `src/books/maintenance/warehouse-access/lookups/warehouse-access-lookup.service.ts:92` | `CompanyUnit.findMany` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/maintenance/warehouse-access/warehouse-access.service.ts:70` | `Membership.findMany` | Core-owned lookup/authorization operation |
| `src/books/maintenance/warehouse-access/warehouse-access.service.ts:135` | `CompanyUnit.findMany` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/maintenance/warehouse-access/warehouse-access.service.ts:445` | `Membership.findMany` | Core-owned lookup/authorization operation |
| `src/books/maintenance/warehouse-maintenance/seed/warehouse-maintenance.seed.ts:15` | `CompanyUnit.findFirst` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/maintenance/warehouse-maintenance/warehouse-maintenance.service.ts:381` | `CompanyUnit.findMany` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/maintenance/warehouse-maintenance/warehouse-maintenance.service.ts:405` | `CompanyUnit.findFirst` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/purchasing/purchase-order/purchase-order.service.ts:405` | `AuditLog.create` | Core audit read/write policy; retain current transaction until approved |
| `src/books/purchasing/purchase-order/purchase-order.service.ts:653` | `CompanyUnit.findFirst` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/purchasing/purchase-request/purchase-request.service.ts:424` | `AuditLog.findMany` | Core audit read/write policy; retain current transaction until approved |
| `src/books/purchasing/purchase-request/purchase-request.service.ts:430` | `AuditLog.count` | Core audit read/write policy; retain current transaction until approved |
| `src/books/purchasing/purchase-request/purchase-request.service.ts:460` | `AuditLog.create` | Core audit read/write policy; retain current transaction until approved |
| `src/books/purchasing/purchase-request/purchase-request.service.ts:686` | `CompanyUnit.findFirst` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/sales/billing/billing.service.ts:150` | `AuditLog.findMany` | Core audit read/write policy; retain current transaction until approved |
| `src/books/sales/billing/billing.service.ts:999` | `CompanyUnit.findFirst` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/sales/billing/billing.service.ts:1149` | `AuditLog.create` | Core audit read/write policy; retain current transaction until approved |
| `src/books/sales/billing/billing.service.ts:1174` | `Membership.findUnique` | Core-owned lookup/authorization operation |
| `src/books/sales/billing-invoice/billing-invoice.service.ts:149` | `AuditLog.findMany` | Core audit read/write policy; retain current transaction until approved |
| `src/books/sales/billing-invoice/billing-invoice.service.ts:958` | `CompanyUnit.findFirst` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/sales/billing-invoice/billing-invoice.service.ts:1108` | `AuditLog.create` | Core audit read/write policy; retain current transaction until approved |
| `src/books/sales/billing-invoice/billing-invoice.service.ts:1133` | `Membership.findUnique` | Core-owned lookup/authorization operation |
| `src/books/sales/billing-statement/billing-statement.service.ts:149` | `AuditLog.findMany` | Core audit read/write policy; retain current transaction until approved |
| `src/books/sales/billing-statement/billing-statement.service.ts:963` | `CompanyUnit.findFirst` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/sales/billing-statement/billing-statement.service.ts:1131` | `AuditLog.create` | Core audit read/write policy; retain current transaction until approved |
| `src/books/sales/billing-statement/billing-statement.service.ts:1156` | `Membership.findUnique` | Core-owned lookup/authorization operation |
| `src/books/sales/sales-invoice/sales-invoice.service.ts:172` | `AuditLog.findMany` | Core audit read/write policy; retain current transaction until approved |
| `src/books/sales/sales-invoice/sales-invoice.service.ts:194` | `CompanyUnit.findFirst` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/sales/sales-invoice/sales-invoice.service.ts:337` | `AuditLog.create` | Core audit read/write policy; retain current transaction until approved |
| `src/books/sales/sales-order/sales-order.service.ts:203` | `CompanyUnit.findFirst` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/sales/sales-quotation/sales-quotation.service.ts:206` | `CompanyUnit.findFirst` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/sales/service-invoice/service-invoice.service.ts:149` | `AuditLog.findMany` | Core audit read/write policy; retain current transaction until approved |
| `src/books/sales/service-invoice/service-invoice.service.ts:958` | `CompanyUnit.findFirst` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/sales/service-invoice/service-invoice.service.ts:1108` | `AuditLog.create` | Core audit read/write policy; retain current transaction until approved |
| `src/books/sales/service-invoice/service-invoice.service.ts:1133` | `Membership.findUnique` | Core-owned lookup/authorization operation |
| `src/books/system-administration/approval-management/approval-management.service.ts:36` | `Module.findMany` | Core catalog lookup/update contract |
| `src/books/system-administration/approval-management/approval-management.service.ts:324` | `AuditLog.findMany` | Core audit read/write policy; retain current transaction until approved |
| `src/books/system-administration/approval-management/approval-management.service.ts:430` | `AuditLog.create` | Core audit read/write policy; retain current transaction until approved |
| `src/books/system-administration/approval-management/approval-management.service.ts:442` | `AuditLog.create` | Core audit read/write policy; retain current transaction until approved |
| `src/books/system-administration/approval-management/approval-management.service.ts:509` | `AuditLog.create` | Core audit read/write policy; retain current transaction until approved |
| `src/books/system-administration/approval-management/approval-management.service.ts:521` | `AuditLog.create` | Core audit read/write policy; retain current transaction until approved |
| `src/books/system-administration/approval-management/approval-management.service.ts:543` | `Module.findFirst` | Core catalog lookup/update contract |
| `src/books/system-administration/approval-management/approval-management.service.ts:561` | `User.findMany` | Core identity/profile/member validation and enrichment |
| `src/books/system-administration/approval-management/approval-management.service.ts:1204` | `Module.findFirst` | Core catalog lookup/update contract |
| `src/books/system-administration/approver-setups/approver-setups.service.ts:37` | `Module.findMany` | Core catalog lookup/update contract |
| `src/books/system-administration/approver-setups/approver-setups.service.ts:104` | `Module.findFirst` | Core catalog lookup/update contract |
| `src/books/system-administration/approver-setups/approver-setups.service.ts:288` | `User.findMany` | Core identity/profile/member validation and enrichment |
| `src/books/system-administration/approver-setups/approver-setups.service.ts:331` | `User.findMany` | Core identity/profile/member validation and enrichment |
| `src/books/system-administration/customized-reports/customized-reports.service.ts:713` | `CompanyUnit.findFirst` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/system-administration/field-management/field-management.service.ts:25` | `Module.findMany` | Core catalog lookup/update contract |
| `src/books/system-administration/field-management/field-management.service.ts:89` | `Module.findUnique` | Core catalog lookup/update contract |
| `src/books/system-administration/field-management/field-management.service.ts:94` | `Module.findUnique` | Core catalog lookup/update contract |
| `src/books/system-administration/transaction-number-sequences/services/transaction-number-sequence-generator.service.ts:237` | `Module.findFirst` | Core catalog lookup/update contract |
| `src/books/system-administration/transaction-number-sequences/services/transaction-number-sequence-generator.service.ts:249` | `CompanyUnit.findMany` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/system-administration/transaction-number-sequences/services/transaction-number-sequence-generator.service.ts:317` | `CompanyUnit.findMany` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/system-administration/transaction-number-sequences/services/transaction-number-sequence-generator.service.ts:382` | `CompanyUnit.findFirst` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/system-administration/transaction-number-sequences/transaction-number-sequences.service.ts:82` | `Module.findFirst` | Core catalog lookup/update contract |
| `src/books/system-administration/transaction-number-sequences/transaction-number-sequences.service.ts:186` | `Module.findFirst` | Core catalog lookup/update contract |
| `src/books/system-administration/transaction-number-sequences/transaction-number-sequences.service.ts:217` | `Module.findFirst` | Core catalog lookup/update contract |
| `src/books/system-administration/transaction-number-sequences/transaction-number-sequences.service.ts:310` | `Module.findFirst` | Core catalog lookup/update contract |
| `src/books/system-administration/transaction-number-sequences/transaction-number-sequences.service.ts:340` | `CompanyUnit.findMany` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/system-administration/transaction-number-sequences/transaction-number-sequences.service.ts:353` | `Module.findMany` | Core catalog lookup/update contract |
| `src/books/system-administration/transaction-number-sequences/transaction-number-sequences.service.ts:389` | `CompanyUnit.findMany` | Core-verified unit IDs/profile; retain Books scalar IDs |
| `src/books/system-administration/transaction-number-sequences/transaction-number-sequences.service.ts:425` | `Membership.findUnique` | Core-owned lookup/authorization operation |
| `src/books/system-administration/transaction-number-sequences/transaction-number-sequences.service.ts:447` | `Membership.findUnique` | Core-owned lookup/authorization operation |
| `src/books/tax/tax.service.ts:432` | `Membership.findUnique` | Core-owned lookup/authorization operation |

No Books/core query, include, select, nested write, relation filter, or Prisma transaction type was switched in this phase. The original active client continues providing all legacy relations.

## 9. Core-verified Books context

**Implemented but not activated in controllers:** `src/core/access/books-context.service.ts:BooksContextService.resolve` returns the opaque `CoreVerifiedBooksContext` interface. It contains only companyId, userId, authorized active companyUnitIds, the requested entitled moduleCode, and one granted permission/action string. A private symbol brand prevents accidental construction from a DTO in typed consumers; the object and unit array are frozen. This is an in-process request value, not a serializable credential or permanent authorization cache.

Usage prerequisites: the payload must originate from verified JWT authentication, and the access requirement must be selected by trusted application code for the operation. Do not bind either parameter wholesale to an HTTP body. JWT signature verification remains Passport/JwtAuthGuard's responsibility. No new endpoint accepts this structure.

The service calls existing CompanyAccessResolver once, propagating its active-user, membership, company, and subscription denial rules. It uses EntitlementService and PermissionService on that returned membership without further database lookups. Company ID is derived from Core membership; any requested company mismatch is rejected. The permission must belong to the selected entitled module, not another module's permission code. Admin action access is retained within an entitled module. Unit scope follows existing company/admin/no-explicit-unit conventions, intersected with active company units so stale foreign/inactive unitAccess entries cannot expand it.

**Limits and explicit deferrals:**

- Current PermissionService unions company-role and unit-role actions. This contract preserves that aggregation; it does not claim distinct action grants per branch. Any future per-branch permission redesign requires separate review.
- Existing CompanyAccessResolver permits missing subscriptions in some legacy cases. The prepared contract still requires an actual enabled module. Existing endpoints are unchanged; do not bulk-switch them assuming exact policy equivalence.
- Super Admin's resolver path returns no verified membership/company profile. The new, unused contract fails closed for that case. A verified administrative company/unit resolver must be designed and tested before adopting it on Super Admin routes; active Super Admin behavior is unchanged.
- Existing JwtAuthGuard already invokes AccessControlService/CompanyAccessResolver. Calling this prepared resolver again after that guard would repeat the lookup. Before adoption, arrange a trusted request-scoped handoff of the already-resolved Core context or choose one resolver entry point. No redundant lookups are added to active requests now.
- CompanyUnitIds authorize scope, not a complete persistence filter. Every Books operation must still include companyId and applicable branch scope on reads, updates, deletes, and nested parent lookups.

## 10. Provisioning transaction boundaries

**Unchanged existing behavior:** `BooksCompanyProvisioningService` accepts legacy Prisma.TransactionClient, not either new provider. It returns success/failure with the original error; callers decide how to propagate/rollback.

| Core caller | Existing atomic scope | Future separation requirement |
|---|---|---|
| Onboarding.saveCompanyDetails, transaction around line 493, Books call around 588 | Company in inactive PROVISIONING state; head office; company/user parties; all Books defaults; Core default roles; draft linkage | Core commits stable identity/draft state first. Books initializes in its own transaction with verified IDs/profiles. Core completes only after confirmed initialization and the original billing/trial/onboarding prerequisites. |
| Onboarding.complete, transaction around 679 | Activation, admin membership, subscription/plan checks, draft completion/deletion | Preserve its exact permitted subscription states and trial rules; do not activate based solely on Books success. |
| WorkspaceCompanies.create, transaction around 121 | Company/head office, Books defaults, roles, membership; later billing setup and cleanup on failure | Preserve manual-payment confirmation requirements and abandoned checkout behavior. Existing automatic/confirmed-manual paths may mark ACTIVE in initial creation; changing this sequence needs explicit approval. Cross-database compensation must replace the current mixed cleanup transaction, not be silently inferred. |
| WorkspaceCompanies.update, transaction around 356 | Core profile and Books company-party synchronization | Future two-step profile sync needs recoverable reconciliation and current response/failure semantics. |
| WorkspaceUsers.create/update, transactions around 102/177 | User, memberships/unit assignments, employee-party links/default accounts, numbering | Core identity commit and Books party synchronization become independent. Existing all-or-nothing behavior cannot be guaranteed merely by using two clients. |

Initialization order remains: company Party, user Party, terms, item variations, UOM, payment types, chart/default accounts, services, credit/debit, disbursement types, collection types, item categories, discounts, responsibility centers, banks, warehouses.

**Prepared recovery design:** keep current statuses/draft/payment records as the starting evidence; do not add a provisioning table automatically. After a Core identity commit, a synchronous authorized Books initialization step should inspect existing company-scoped defaults and use their existing uniqueness/upsert checks inside one Books transaction. Only record completion/activation after the original payment/subscription/trial prerequisites and required defaults have been verified. On failure leave recoverable identity without marking successful activation, surface the failure, and permit an explicit authorized repair only after inspecting the durable state. Re-check billing eligibility on retries; do not replay payment application or create another company from an abandoned checkout. A crash between Books commit and Core completion requires inspection-based reconciliation, not unconditional re-seeding.

Not all existing seeders have proven concurrent retry safety. Existing compound uniqueness and prior-record checks are helpful but do not establish a fully idempotent distributed workflow. `prisma/company-bootstrap` still filters active companies; it is not broadened to inactive PROVISIONING companies. **No retry, background job, new table, or transaction split is implemented.**

Workspace employee-party synchronization preserves `(companyId,userId)` and `(companyId,partyCodeNo)` uniqueness, existing selected-party ownership checks, default account updates, and numbering. Later recovery must reconcile by company/user and selected party, reject parties linked to another user, and keep allocation/check/write in one Books transaction. Core user activation and membership success must not be presented as proof that the Books party exists. No Payroll employee model is added.

## 11. Shared AuditLog compatibility

**Decision retained:** one Core-owned AuditLog; no Books/Payroll/CRM audit models. Existing shared implementation is `src/common/utils/audit-trail.util.ts`, plus direct Core and Books writers. AuditLog and actorUser/company joins exist in the legacy/Core schema, not the independent Books client.

Examples requiring a deliberate audit consistency decision before cutover:

- `src/books/sales/sales-invoice/sales-invoice.service.ts:337` writes `tx.auditLog.create` alongside the financial operation.
- `src/books/system-administration/approval-management/approval-management.service.ts:430,442,509,521` writes approval and affected-record audit entries in the same transaction.
- `src/books/cash-disbursement/cash-advance/cash-advance-settlement.service.ts:90` writes through a passed transaction client.
- PurchaseRequest/PurchaseOrder/AccountsPayableVoucher private writeAuditEvent methods accept the caller's legacy write client; multiple callers pass tx. Their transaction coupling must be reviewed per caller, not only per helper definition.
- SalesOrder/SalesQuotation/DeliveryReceipt and cash/disbursement services use writeModuleAuditEvent or wrappers; the helper chooses `input.client ?? defaultClient`, preserving caller-supplied transactions. Read and write adapters must be separated together.
- Some sales service audit writers currently use `this.prisma.auditLog.create` directly (billing, billing-invoice, billing-statement, service-invoice), so existing transaction atomicity differs by workflow. Do not describe every audit write as atomic today.

A future `CorePrismaService.client.auditLog.create` inside a Books transaction callback would be a second independent commit, even within one Nest process and on one PostgreSQL server. It cannot preserve atomicity. Approved policy is required for audit failure, financial rollback/reporting, durable reconciliation, and API responses before those financial paths switch clients. A new queue/outbox/table is not justified or implemented here; Core-owned audit is a known cutover blocker for current atomic writers. No audit write is moved outside its transaction or made fire-and-forget.

Workspace audit APIs and shared audit DTO/name/date/order behavior remain unchanged. Books audit history must eventually query Core events while keeping Books approval history in Books and enriching users through Core.

## 12. Legacy application compatibility

- Existing `src/prisma/prisma.service.ts`, `src/app.module.ts`, bootstrap/PORT, controllers, guards, config validation, routes, business services, schemas, migrations, and deployment files are unchanged by Phase 2.3.
- Existing AppModule still initializes legacy PrismaService using DATABASE_URL/DIRECT_URL. New providers require no POSTGRES_URL until used; tests compile/init/close PrismaModule with a mocked legacy connection and no POSTGRES_URL.
- The context module constructs no clients and performs no authorization lookup during startup; existing request paths do not call it.
- Package scripts and dependency versions remain unchanged in this phase. Postinstall's existing helper adds only offline Core/Books generation; it never runs a migration or seeder. Generation-only URLs are synthetic child-process values, not edits to .env or database targets for live application queries.
- Retained all original root command names, all 168 legacy migration directories, and every active declaration (136 models / 101 enums). Hash comparison of 181 active schema/model/history files against the recorded pre-foundation snapshot found zero changes. Phase 2.3 makes no changes to independent schema definitions either.
- All 76 tracked controller files match HEAD. Static source review finds the existing HTTP listener only in main.ts (`PORT ?? 3000`). The existing OpenAPI script also calls NestFactory to construct metadata, but creates no additional HTTP listener. No OpenAPI snapshot was regenerated or overwritten.

This is static/mocked compatibility evidence plus successful build/tests, not a claim of runtime database-backed billing/onboarding/accounting validation.

## 13. Validation results

Executed on 2026-10-14 without PostgreSQL connections. Schema validation commands received synthetic localhost-only process variables (`APP_ENV=local`, legacy DATABASE_URL/DIRECT_URL to a synthetic gr8neo target, POSTGRES_URL to its server root); no environment files were edited. Prisma validation/generation reads schema/config and does not require a live database.

| Check | Actual result |
|---|---|
| Focused provider/context tests | 2 suites / 22 tests passed. |
| `node scripts/generate-prisma-client.cjs` | Legacy, Core, Books clients generated with Prisma 6.19.3; synthetic generation-only URLs; no database access. |
| `corepack pnpm run db:validate:local` | Passed; active 136 models/101 enums. |
| `corepack pnpm run db:validate:core` | Passed; 37 models/27 enums. |
| `corepack pnpm run db:validate:books` | Passed; 99 models/74 enums. |
| `corepack pnpm run db:validate:payroll` | Passed; unchanged empty-model foundation. |
| `corepack pnpm run db:validate:crm` | Passed; unchanged empty-model foundation. |
| `corepack pnpm run build` | Passed; original legacy output layout retained. |
| `corepack pnpm run typecheck` | Passed after correcting a test-only union overload call (see below). |
| `corepack pnpm test --runInBand` | 204 suites / 1,003 tests passed, including 22 new focused tests. |
| `corepack pnpm run lint:check` | Passed with no reported diagnostics. |
| `corepack pnpm run test:prisma-foundation` | 33 Node foundation/environment-guard tests passed. |
| Compiled-provider smoke check from `/tmp` | Both compiled providers import without POSTGRES_URL; root package aliases resolve correct generated clients; generated DMMF/export counts Core 37/27 and Books 99/74; explicit access rejects missing configuration before construction. No real client instantiated in this smoke check. |
| Legacy file/hash inventory | 181 active schema/model/history files unchanged; 168 migration directories retained. |
| Route/consumer inspection | 76 tracked controllers unchanged; no business consumer of either new Prisma provider or BooksContextService; existing routes and sole listener unchanged. |
| `git diff --check` | Passed. |

The initial typecheck found TS2349 in the new parameterized provider test because Core/Books `$transaction` overloads form an incompatible union. The test now narrows the mocked client type before exercising the native transaction API; final typecheck passes. No production Prisma type error was hidden or suppressed.

Focused tests cover dormant module registration/init/close with legacy mocked, legacy environment validation without POSTGRES_URL, exact domain client/URL selection, no other domain constructor call, credential-safe missing/malformed config errors, singleton reuse, native batch transaction delegation, cleanup once, cleanup error propagation, and no use after shutdown. Context tests cover Core-derived IDs, frozen scope, company/unit mismatch, stale unit exclusion, entitled module and permission matching, permission denial/override, admin scope, no membership, Super Admin deferral, and propagation of Core subscription denial. Existing Core resolver/auth/provisioning/billing/party tests remain part of the full passing suite.

Full application startup/HTTP endpoints and real database transactions were intentionally not exercised, because the unchanged legacy startup hook connects to PostgreSQL. Mock-based module startup does not claim a live API/DB smoke test. No provisioning, migration, db push, seed, repair, database reset, dependency installation, or deployment command was executed.

## 14. Remaining work before database cutover

1. Refactor Core/Books query boundaries one feature at a time using the migration maps, with API fixtures and tenant-negative tests. Update generated model/enum/TransactionClient imports with their actual owner.
2. Resolve administrative context and request handoff before adopting BooksContextService; retain current guards and endpoint-specific policies until equivalence tests cover them.
3. Replace cross-domain include/select/relation filters and Core inverse relation reads; preserve pagination/order/report payloads. Keep all scalar IDs and tenant scopes.
4. Approve audit failure/consistency policy before moving Books financial operations with transactional Core audit writes.
5. Prove company initialization and employee-party retry/concurrency safety and design compensating cleanup. Do not pass one domain's transaction client into the other domain service.
6. Approve independent migration baselines, custom SQL/view/index handling, backup/restore, ID/sequence preservation, reconciliation, staging cutover, and rollback. Empty domain migration folders remain unchanged.
7. Plan packaging of generated clients/native engines for the production platform and explicit domain runtime enablement. New providers remain dormant until databases and deployment prerequisites are approved.

## 15. Recommended next phase

Approve a narrow, source-only Core/Books lookup and query compatibility batch while still using legacy persistence: establish Core catalog/profile/unit lookup contracts, preserve response fixtures, and remove one small Books feature's dependence on cross-domain include payloads. In parallel, decide the audit/activation consistency requirements that block independent commits. Do not switch connections or create databases as part of that batch without a separate approved migration plan.

This report supersedes Phase 2.2's statement that no domain providers are registered: Core and Books are now registered but dormant. Its database/model ownership and no-cutover status remain applicable. No further phase has started.
