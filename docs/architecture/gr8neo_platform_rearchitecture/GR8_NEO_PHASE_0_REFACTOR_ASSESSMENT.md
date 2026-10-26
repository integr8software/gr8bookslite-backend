# GR8 NEO Phase 0 Backend Refactor Assessment

**Assessment date:** 2026-10-13

**Repository:** `gr8bookslite-backend`
**Scope:** Current implementation discovery, safe validation, and a proposed incremental Phase 1 repository plan. No architecture or database changes are implemented by this assessment.

## Evidence labels

- **Verified current implementation**: observed in this checkout's source, configuration, Git metadata, or validation result.
- **Proposed future architecture**: target from the Phase 0 request, not a current implementation fact.
- **Decision required**: resolve before implementing the affected boundary.
- **Risk**: migration concern inferred from verified code.

## 1. Executive Summary

### Verified current implementation

The backend is one npm-managed NestJS application (`erp-backend`) with one root `AppModule`, one process entry point, one global Prisma service/client, one PostgreSQL datasource, one Prisma schema, and one ordered migration history. Nest feature modules exist, but they are not independent applications or database boundaries. The frontend is maintained in a separate repository.

The live schema contains **136 Prisma models and 101 enums**; `prisma/migrations/` has **168 migration directories**. The history starts at `20260715000000_initial_baseline` and reaches `20261012110000_sales_invoice_header_fields`. One PostgreSQL migration lock is present. No workspace applications or package boundaries are set up in this repository. Existing models cover platform/accounting responsibilities; there are no Payroll or CRM model families.

Highest-risk seams are (1) the joined User/Membership/Company/Subscription/plan/module/permission authorization graph, (2) Accounting relations to Company and CompanyUnit, (3) posting/document flows whose writes use one database transaction, (4) onboarding/company bootstrap that provisions both platform and Accounting records, and (5) the single migration history. Product/module catalogs already exist, but runtime authorization and Accounting persistence are still in one database.

### Recommendation

Choose **Option C** for Phase 1: keep `src/` and the running application shape while introducing workspace configuration and future app boundaries incrementally. Do not relocate the current code or change the entry point first. Preserve root scripts, the generated client, migration history, `dist/src/main.js`, and current deployment behavior while establishing repeatable workspace-aware checks. Do not split databases in Phase 1. This minimizes import churn and supports a one-developer migration.

## 2. Current Git and Environment Baseline

| Item | Observed |
|---|---|
| Git branch | `develop`, tracking `origin/develop` |
| HEAD | `d9af6f634ecda9cbcd19bb3d2981c73d19ac0cc7` |
| Initial working tree | Clean; only branch/tracking line appeared in `git status --short --branch` |
| Node.js / npm | Node `v22.17.1`; npm `10.9.2` |
| Package manager | npm; `package-lock.json` present; no `packageManager` field observed |
| NestJS | `@nestjs/core` declared `^11.0.1`; Nest CLI used |
| Prisma | `prisma` and `@prisma/client` declared `^6.19.3`; `prisma.config.ts` selects classic engine |
| PostgreSQL | Schema and migration lock identify PostgreSQL. Local `psql` client is 18.3; server version is not discoverable without DB access and is not asserted. README discusses Neon for staging. |
| Workspace setup | No npm workspaces, Nx/Turborepo config, `apps/`, or `packages/` observed at repo root |

Important scripts include `build`, `typecheck`, `test`, `test:e2e`, `lint:check`, `db:validate:local`, and guarded database status/migration/seed/provision/repair scripts. Mutating commands such as `db:reset:local`, `db:rebuild:local`, migrations, seeders, provisioning and repair were inspected but not run. Database commands are wrapped by `scripts/run-with-env.cjs` or `scripts/run-with-process-env.cjs`; `scripts/env/database-guard.cjs` checks the target environment/database.

## 3. Existing Backend Architecture

- `src/main.ts` creates `AppModule` with raw-body capture, applies HTTP and Swagger setup, and listens on `PORT` (default 3000).
- `src/app.module.ts` composes global configuration, cache, throttling, `PrismaModule`, storage and feature modules. `ThrottlerGuard` is registered as `APP_GUARD`.
- `src/app.setup.ts` configures CORS, security headers, root health response, optional VPS static storage, `/api`, URI versioning, validation and global exception filtering.
- `src/prisma/prisma.module.ts` is global and exports `PrismaService`, which extends the generated Prisma client. Feature services inject it directly.
- `src/openapi.ts` serves Swagger at `/api/docs` and `/api/docs-json`; `openapi.json` is a checked-in generated snapshot.
- `prisma/schema.prisma` and `prisma.config.ts` configure one generated client and one PostgreSQL datasource. `DATABASE_URL` is the schema/runtime URL; `DIRECT_URL` is supplied for Prisma CLI/admin use.

There are **80 feature module files under `src/modules/`**, eight shared/infrastructure modules under `src/common/`, `src/currency/`, `src/prisma/` and `src/storage/`, plus `src/app.module.ts` (89 `*.module.ts` files total). This is feature-level modularity, not independent deployments or data ownership. Existing builds produce `dist/src/main.js`.

## 4. Existing Repository Structure

```text
gr8bookslite-backend/
├── src/{common,config,modules,prisma,storage}/  # one Nest application
├── src/{app.module.ts,app.setup.ts,main.ts,openapi.ts}
├── prisma/schema.prisma                       # 136 models / 101 enums
├── prisma/migrations/                         # 168 PostgreSQL folders
├── prisma/{company-bootstrap,provisioning,seeds,scripts,seed-data}/
├── scripts/env/                               # loaders and DB guards
├── docs/                                      # architecture, domain, ops
├── test/                                      # Jest e2e setup/specs
├── .github/workflows/                         # quality, security, deploy/health
├── package.json, package-lock.json
├── prisma.config.ts, nest-cli*.json, tsconfig*.json
├── ecosystem.config.cjs, web.config
└── openapi.json
```

No source was moved and no workspace was created.

## 5. NestJS Module Inventory

The 80 feature module files under `src/modules/` are grouped below by actual feature path and responsibility. The remaining eight modules plus the composition root are listed in the shared infrastructure row. Modules in a row form one workflow family. Separation difficulty concerns the current direct use of the global Prisma client and shared access context.

| Current paths | Verified responsibility / dependencies | Proposed ownership | Difficulty and migration risk |
|---|---|---|---|
| `src/common/access/{access-control,company-access/company-access-resolver,entitlements/entitlement,permissions/permission,sidebar/sidebar-builder}.module.ts`; `src/common/currency/company-currency.module.ts`; `src/prisma/prisma.module.ts`; `src/storage/storage.module.ts`; `src/app.module.ts` | Access orchestration/resolver, entitlements, permissions, sidebar, currency, global Prisma, storage and root composition. Most are imported by feature modules; Prisma is global. | Shared contracts/access (Core-owned resolution); storage/shared infrastructure; product data clients later. `AppModule` remains composition only. | **High** for access and persistence: these modules anchor the current global graph; split providers only after app contracts exist. |
| `modules/auth` | Registration, login, verification, OAuth, password flows, company-context switch; Prisma, JWT, mail, access control. | Core | **High**: all guarded product APIs depend on company context and token semantics. |
| `modules/users`, `modules/workspace/users` | User profile/avatar, membership management, employee-party links and transaction numbering. | Core; employee-party link crosses domain | **High**: User is referenced by approvals, audit and business actor fields. |
| `modules/workspace/companies` | Company/unit lifecycle, membership and roles, audit, bootstrap; imports billing, reference, storage and Accounting seed helpers. | Core lifecycle plus Accounting provisioning boundary | **Critical**: portions create platform and product state through one Prisma client. |
| `modules/company/branch-roles`, `modules/company/branch-users` | Unit/branch roles and user access. | Core | **High**: Accounting must enforce unit/company permissions independently. |
| `modules/billing` | SaaS subscription billing, PayMongo checkout/payment methods, attempts, webhooks, invoices and status transitions. | Core centralized billing | **Critical**: webhook idempotency and entitlements depend on transactional state. |
| `modules/onboarding` | User/company/plan/payment onboarding, logo storage and finalization; imports auth, billing, reference, storage. | Core orchestration; Accounting defaults later provisioned separately | **Critical**: current DB transaction cannot span future databases. |
| `modules/master/plan-and-packages`, `module-systems`, `default-roles` | Plan/package, product/system/module/sidebar catalog and role defaults. | Core | **High**: runtime authorization consumes these mappings. |
| `modules/workspace/audit-logs` | Workspace audit records and access. | Core audit; product audit ownership decision | **Medium**: AuditLog relates to User and optional Company. |
| `modules/health` | API health endpoint. | Shared infrastructure / per-app health | Low; deployment probes rely on its route. |
| `modules/reference`, `modules/address` | Address autocomplete, PSGC and reference lookups for onboarding/forms/party. | Decision: shared service/package or product-owned data | **Medium**: lookup usage does not make data Core-owned automatically. |
| `modules/dashboard` | Company-scoped summaries over Accounting data. | Accounting | **Medium**: query aggregates remain product-data dependent. |
| `modules/table-preferences` | User/company/module table preferences. | Decision: Core or product UI preferences | **Medium**: mixed user and company keys. |
| `modules/maintenance/{bank-masterfile,chart-of-accounts,collection-type,credit-debit-maintenance,disbursement-type,discount-maintenance,form-signatories,item-category,item-variations,items,party-maintenance,payment-type-maintenance,project-maintenance,responsibility-center,services-maintenance,terms-maintenance,unit-of-measurement,warehouse-access,warehouse-maintenance,warehouse-storage}` | Company-scoped Accounting/Inventory setup, directly using Prisma; shared by document posting/lookups. | Accounting | **High**: dense model graph and company bootstrap coupling. |
| `modules/tax` | Tax catalog and accounting posting rules; document/posting and global provisioning usage. | Decision: reference catalog vs Accounting ownership; posting rules Accounting | **High**: catalog and operational mappings currently connected. |
| `modules/system-administration/{approval-management,approver-setups,customized-reports,field-management,ocr-maintenance,transaction-number-sequences}` | Approval, sequences, reports, module fields and OCR settings. | Accounting except field catalog ownership decision | **High**: approvers reference Core User; sequences reference Core units. |
| `modules/ocr` | Accounting-document extraction, normalization, validation and AWS Textract use; company config and access checks. | Accounting capability | **High**: OCR is document-specific, not Core by virtue of reusable provider plumbing. |
| `modules/ai-assistant` | AI chat/tools and optional voice transcription; profiles cover Accounting modules. | Decision; current profiles are Accounting-oriented | **Medium-high**: module authorization, company scope, queues and profiles are coupled. |
| `modules/accounts-payable/{accounts-payable,accounts-payable-voucher}` | AP voucher and posting workflows. | Accounting | **High**: Party/COA/unit and journal transaction dependencies. |
| `modules/purchasing/{purchasing,purchase-request,purchase-order}` | Requests/orders, vendors, items, projects and branch units. | Accounting | **High**: transitions and downstream AP/inventory links. |
| `modules/cash-disbursement/{cash-disbursement,advances-to-suppliers,cash-advance,cash-voucher,count-sheet,disbursement-voucher,petty-cash-replenishment,petty-cash-voucher,request-for-payment,revolving-fund-replenishment,revolving-fund}` | Disbursement, advances, petty/revolving cash, approval and posting. | Accounting | **High**: source allocation and posting must stay locally atomic. |
| `modules/cash-receipt/{cash-receipt,acknowledgement-receipt,collection-receipt,official-receipt,provisional-receipt}` | Receipt documents, applications and accounting postings. | Accounting | **High**: preserve receipt numbering, status and journal links. |
| `modules/general-journal/{general-journal,credit-memo,debit-memo,journal-voucher}` | Journal and adjusting documents. | Accounting | **Critical**: preserve balanced posting and source/journal linkage. |
| `modules/sales/{sales,billing-invoice,billing-statement,billing,sales-invoice,sales-order,sales-quotation,service-invoice}` | Customer invoicing, statements and sales documents. This `billing` is not SaaS billing. | Accounting | **Critical**: tax, Party, COA, receipts, posting and fulfillment transactions. |
| `modules/inventory/delivery-receipt` | Delivery receipt, sales order, warehouse, party and invoice links. No stock-ledger family identified in schema. | Accounting & Inventory | **High**: operational cross-record links; don't infer absent inventory behavior. |

Most feature services use `PrismaService` directly. A directory move alone would not isolate generated types, provider tokens, imported helpers, or transactions.

## 6. Domain Ownership Classification

| Class | Actual current responsibilities | Notes |
|---|---|---|
| **A. CORE PLATFORM** | Auth/identity, users, companies/units/memberships, roles/access, platform/product catalogs, plans/subscriptions, SaaS billing, onboarding, workspace audit, default roles. | Current persistence is not separated from product data. |
| **B. ACCOUNTING & INVENTORY** | Purchasing, AP, cash receipt/disbursement, sales, general journal, accounting approvals, COA, Party, items, warehouses, UOM, tax setup, reports and transaction numbering. | Company/unit scoped and Prisma-coupled. |
| **C. SHARED INFRASTRUCTURE** | Config/bootstrap, logging/error handling, guards/decorators/auth interfaces, validation, storage adapters, DB safety wrappers and health mechanics. | Share only stable contracts with actual consumers. |
| **D. REQUIRES DECISION** | Address/reference catalogs, Tax catalog vs posting rules, table preferences, AI assistant, AuditLog product split, employee Party links, OCR provider plumbing and report metadata. | Reusable does not mean Core-owned. |

No Payroll/CRM modules or models were found. Product catalog records and planning docs do not establish those products as implemented.

## 7. Prisma Model Inventory

### Counts and configuration

| Item | Current observation |
|---|---|
| Models / enums | **136 / 101** |
| Datasource | One `db`, PostgreSQL, `env("DATABASE_URL")` in `prisma/schema.prisma` |
| Generator | One `prisma-client-js` |
| Prisma config | `prisma.config.ts` points to one schema, migration folder and seed command; defines `DATABASE_URL` and `DIRECT_URL` |
| Migration history | 168 folders; PostgreSQL lock; baseline `20260715000000_initial_baseline`; latest `20261012110000_sales_invoice_header_fields` |
| Seeds | `prisma/seed.ts` orchestrates `prisma/seeds/` and domain seed modules; additional seed/provision/repair CLIs live in `prisma/scripts/` |
| DB assumptions | PostgreSQL enums, UUID, JSON, Decimal, dates/times, autoincrement, raw SQL, views/reference data and PostgreSQL-specific SQL; one ordered history |

### Complete model ownership inventory

The following groups account for all 136 declarations in `prisma/schema.prisma`. The group is a proposal for ownership, not a persistence split.

| Proposed class | Models |
|---|---|
| **CORE — identity, tenant, access, catalog, billing** | `User`, `UserAuthIdentity`, `AuthSessionHandoff`, `EmailVerificationCode`, `UserOnboardingDraft`, `Company`, `CompanyUnit`, `Membership`, `MembershipUnitAccess`, `CompanyRole`, `CompanyRolePermission`, `MembershipPermission`, `UserTablePreference`, `AuditLog`, `Module`, `ModuleField`, `ModuleSystem`, `ModuleSystemModule`, `ModuleSystemSidebar`, `Permission`, `PlatformVersion`, `MasterDefaultRole`, `SubscriptionPlan`, `SubscriptionPlanPrice`, `SubscriptionPlanUsageRule`, `SubscriptionPlanDiscountTier`, `SubscriptionPlanModule`, `SubscriptionPlanSystem`, `CompanySubscription`, `SubscriptionInvoice`, `BillingPaymentAttempt`, `BillingCustomer`, `BillingPaymentMethod`, `BillingWebhookEvent`. |
| **ACCOUNTING — company controls and master data** | `ApproverSetup`, `ApproverSetupUser`, `ApprovalRule`, `ApprovalTransaction`, `ApprovalTransactionApprover`, `FormSignatorySetup`, `FormSignatoryRow`, `TransactionNumberSequence`, `ChartAccount`, `CompanyAccountMapping`, `DefaultAccount`, `BankAccount`, `ServiceMaintenance`, `Term`, `ProjectMaintenance`, `ItemAttribute`, `ItemAttributeValue`, `ItemCategory`, `Warehouse`, `WarehouseBranch`, `WarehouseAccess`, `UnitOfMeasurement`, `PaymentType`, `Discount`, `ResponsibilityCenter`, `ResponsibilityCenterClassification`, `ResponsibilityCenterType`, `CreditDebitMaintenance`, `CustomizedReportLayout`, `OcrModuleConfig`, `TaxPostingRule`. |
| **ACCOUNTING — party, inventory catalog, purchasing/sales fulfillment** | `Party`, `PartyAddress`, `PartyEntityType` (global catalog ownership decision), `ItemBasicInfo`, `ItemPricing`, `ItemSupplier`, `PurchaseRequest`, `PurchaseRequestEntry`, `PurchaseOrder`, `PurchaseOrderEntry`, `DeliveryReceipt`, `SalesQuotation`, `SalesQuotationEntry`, `SalesOrder`, `SalesOrderEntry`, `SalesInvoice`, `SalesInvoiceDeliveryReceipt`. |
| **ACCOUNTING — AP, cash, sales, receipt, journal** | `AccountsPayableVoucher`, `AccountsPayableVoucherDetails`, `CashVoucher`, `CashVoucherDetail`, `CashVoucherSourceAllocation`, `DisbursementVoucher`, `DisbursementVoucherDetail`, `DisbursementVoucherSourceAllocation`, `CashAdvance`, `CashAdvanceLiquidationBatch`, `CashAdvanceLiquidationLine`, `CashAdvanceSettlementDocument`, `CashAdvanceDetail`, `PettyCashVoucher`, `PettyCashVoucherDetail`, `PettyCashReplenishment`, `PettyCashReplenishmentDetail`, `PettyCashCountSheet`, `PettyCashCountDenomination`, `PettyCashCountCheck`, `PettyCashCountVoucher`, `RevolvingFund`, `RevolvingFundDetail`, `RevolvingFundReplenishment`, `RevolvingFundReplenishmentDetail`, `RequestForPayment`, `RequestForPaymentDetail`, `AdvancesToSupplier`, `ServiceInvoice`, `ServiceInvoiceDetails`, `OfficialReceipt`, `OfficialReceiptDetails`, `CollectionReceipt`, `CollectionReceiptDetails`, `AcknowledgementReceipt`, `AcknowledgementReceiptDetails`, `ProvisionalReceipt`, `ProvisionalReceiptDetails`, `BillingInvoice`, `BillingInvoiceDetails`, `Billing`, `BillingDetails`, `BillingStatement`, `BillingStatementDetails`, `JournalVoucher`, `JournalEntryHeader`, `JournalEntryDetail`, `CreditMemo`, `DebitMemo`. |
| **SHARED / INFRASTRUCTURE or decision** | `Region`, `Province`, `CityMunicipality`, `Barangay` (shared reference), `Tax` (catalog ownership decision); `PartyEntityType` (above). | There is no Payroll or CRM model family. |

Enums are centralized in this schema/client. Families cover identity/tenant, authorization/access, subscription/billing/payment, accounting documents, tax, inventory/master records and provider statuses. Moving models also requires moving/contracting enums and relation types; schema declarations remain authoritative.

## 8. Database Ownership Matrix

Target names are proposed only; they do not exist by virtue of this assessment. Current relations are within one PostgreSQL database.

| Prisma model | Current relationships / use | Proposed database | Risk |
|---|---|---|---|
| `User` | Auth, Membership, onboarding, billing, audit, approvers, employee Party. | `gr8neo_core` | **Critical**: preserve IDs and actor history across product boundary. |
| `Company` | Parent of units, memberships, subscriptions, roles, audit and many company-owned Accounting rows; Accounting relations often Cascade. | `gr8neo_core` | **Critical**: removing DB cascades changes lifecycle behavior. |
| `CompanyUnit` | Belongs to Company; role/access, numbering, warehouses and many branch-scoped documents; Restrict/Cascade behaviors. | `gr8neo_core` | **Critical**: unit-company validation and preserved IDs are pervasive. |
| `Membership` | Composite `[userId, companyId]`, User/Company/role/override/unit-access relations. | `gr8neo_core` | **Critical**: auth currently loads this graph with entitlements. |
| `CompanyRole`, `CompanyRolePermission`, `MembershipPermission`, `MembershipUnitAccess`, `Permission` | Company/unit roles, permissions and overrides. | `gr8neo_core` | **High**: Accounting must receive fresh trusted access context. |
| `Module`, `ModuleSystem`, `ModuleSystemModule`, `ModuleSystemSidebar`, `ModuleField`, `SubscriptionPlanModule`, `SubscriptionPlanSystem` | Product catalog, plan entitlements and navigation used at runtime. | `gr8neo_core` | **High**: catalog parity directly affects access. |
| `SubscriptionPlan`, `CompanySubscription` | Plan/system and company status; used by billing and auth. | `gr8neo_core` | **Critical**: billing transitions determine access. |
| `SubscriptionInvoice`, `BillingPaymentAttempt`, `BillingCustomer`, `BillingPaymentMethod`, `BillingWebhookEvent` | Payment state and provider events linked to company/user/subscription. | `gr8neo_core` | **Critical**: preserve idempotency and payment state transitions. |
| `ChartAccount`, `CompanyAccountMapping`, `DefaultAccount` | Company chart/defaults referenced by postings and documents. | `gr8neo_accounting` | **Critical**: keep posting references and transactions local. |
| `Party`, `PartyAddress`, `PartyEntityType` | Used by procurement/AP/sales/receipts; Party may link a workspace User. | Accounting; entity type ownership decision | **High**: employee link crosses Core; retain snapshots/history. |
| Item models, `UnitOfMeasurement`, `Warehouse`, `WarehouseBranch`, `WarehouseAccess` | Company item/catalog/warehouse data; unit/user permissions and document links. | `gr8neo_accounting` | **High**: logical unit/user references need independent validation. |
| Approval models | Company rules/transactions; approver User FKs currently Cascade. | `gr8neo_accounting` | **High**: preserve history when Core users deactivate/delete. |
| `TransactionNumberSequence`, `FormSignatorySetup`, `FormSignatoryRow` | Unit number counters and company/unit form configuration. | `gr8neo_accounting` | **High**: retain counters and actor references. |
| AP/purchasing/cash/sales/journal/receipt/inventory transaction models | Company/unit, Party, COA, warehouse, parent-child relations, scalar creator/updater IDs. Internal FKs include Cascade, Restrict and SetNull. | `gr8neo_accounting` | **Critical**: copy related transaction graph together; preserve IDs/sequences/posting. |
| `Tax`, `TaxPostingRule` | Catalog is consumed in tax selection and accounting posting. | `Tax`: decision; `TaxPostingRule`: `gr8neo_accounting` | **High**: avoid splitting catalog from its operational mappings without contract. |
| Address/PSGC models | Reference trees used by address/onboarding flows. | Decision: Core service/package or local copy | **Medium**: ownership and catalog update policy. |
| `AuditLog`, `UserTablePreference`, `CustomizedReportLayout`, `OcrModuleConfig` | Mixed user/company/product concerns; layouts/OCR settings are Accounting-specific. | Decision for audit/preferences; Accounting for layout/OCR | **Medium-high**: settle event ownership and retention. |

Section 7 assigns the remaining declared models.

## 9. Cross-Database Relationship Analysis

### Relationship edges and behavior

| Current relation/field | Current FK behavior | Future treatment / risk |
|---|---|---|
| Accounting `companyId` → `Company.id` | Many explicit relations; often required and `onDelete: Cascade`. | Preserve integer IDs as logical Core IDs. Validate company context. Company removal can no longer cascade; define lifecycle policy first. |
| Accounting `branchUnitId` / `unitId` → `CompanyUnit.id` | Many required `Restrict`; some access/setup `Cascade`; CompanyUnit self-parent `SetNull`. | Preserve values and nullability. Validate `(companyId, unitId)` in Core/trusted context; a caller-provided unit ID is not proof of access. |
| Accounting `createdByUserId`, `updatedByUserId`, approver `userId` → User | Many actor IDs are scalar with no Prisma relation; explicit approver/warehouse relations may `Cascade`. | Preserve IDs; keep historical actor attribution after user deactivation. Decide when writes must verify Core identity. |
| `Membership.userId/companyId` → User/Company | Required composite key, cascades and role/permission/unit-access relations. | Keep the graph in Core. Provide a trusted scoped auth contract to Accounting. |
| Billing/subscription company and user references | Relations across Company, User, subscription/payment entities; Cascade and SetNull semantics. | Keep together in Core initially; billing/access consistency otherwise becomes distributed state. |
| `Party.userId` → User | Employee Party link added in migration `20261007000000_link_workspace_users_to_employee_parties`. | Preserve User ID as logical link or define immutable external identity; reconcile assignment/deactivation. |
| Accounting transaction → Party/COA/Warehouse/parent document | Internal Restrict/SetNull/Cascade relationships. | Keep these transaction/master relationships within Accounting. |

### Query, writes, transactions and integrity

- `CompanyAccessResolver` loads active User, Membership, Company, units, latest usable subscription, plan systems/modules/sidebar, role permissions, unit access and user overrides in a nested query. It is a strong Core graph dependency.
- Feature services use nested Prisma reads/writes for headers, details, allocations, Party, COA and unit records. Required/optional relationships and response mapper includes matter for existing frontend behavior.
- `$transaction` is used in auth, billing, onboarding, workspace/company, purchasing, sales, AP/cash/journal flows and payment application. It is atomic only because these records share one client/database. Accounting posting should remain within one Accounting DB transaction; cross-DB onboarding cannot retain this atomicity.
- `Cascade`, `Restrict`, `SetNull` encode actual deletion behavior. Removing cross-DB FKs also removes enforcement, not merely relation syntax.
- Scalar actor IDs are not always FK-backed but remain data/query dependencies.

Before split: snapshot row counts; validate cross-domain orphan references; preserve Company/User/CompanyUnit and transaction identifiers; validate unit-company pairs, Party-user links, subscriptions, COA references, parent-child records, journal balances, transaction numbering and webhook idempotency. Do not remove relations or change field types in Phase 0.

## 10. Authentication and Tenant Architecture

### Current flow

1. `JwtStrategy` validates bearer-token signature and expiry and returns the payload.
2. `AccessControlService` invokes `CompanyAccessResolver`, which checks active User; for a non-super-admin with company context it looks up composite Membership `(userId, companyId)` and verifies Membership/Company status.
3. The resolver selects a usable CompanySubscription and loads plan/system/module/sidebar data, CompanyRole permissions, unit access and user permission overrides.
4. `AccessControlService` builds `AuthUser` with company ID, role/status, access scope, entitlements, permissions and sidebar data.
5. Guards/decorators check permission metadata; company-access helpers and feature services enforce company/unit-specific operations.

The JWT selects company context but the resolver rechecks the user/membership live. No active branch claim, database routing, tenant Prisma extension or RLS was identified. Unit permissions exist in MembershipUnitAccess; product services still need tenant and branch filters. `SUPER_ADMIN` has a resolver bypass and special guard semantics.

### Ownership and threat controls

- **Core retains:** User, Company, CompanyUnit lifecycle, Membership, role/permission assignment, product subscription entitlements and company-switch authorization.
- **Accounting independently enforces:** authenticated/trusted company context, company-filtered reads/writes, unit belongs to that company, user has branch scope, product permissions, and tenant-scoped object IDs. A `companyId` supplied by a client alone is not authorization.
- Future signed claims/API/cache must define revocation latency. Current per-request database resolution is fresher than a long-lived entitlement token.

| Risk | Current basis | Required mitigation/validation |
|---|---|---|
| Unauthorized company selection | Resolver checks Membership and status. | Preserve checks; test forged/stale company IDs and company-switch behavior. |
| Cross-tenant query exposure | Tenant scoping is in services, not RLS/global Prisma enforcement. | Inventory tenant-owned endpoints; negative tests with foreign record IDs. |
| Wrong/foreign branch unit | Branch roles and unit access exist; requests include branchUnit IDs. | Check `(companyId, unitId)` and membership scope on every write/read; test foreign unit IDs. |
| Stale permission/subscription state | Runtime resolver queries Core graph per request. | Define claim/cache TTL and revocation guarantees before decoupling. |
| Super Admin access | Resolver bypasses membership for `SUPER_ADMIN`. | Explicitly scope admin operations in each API; don't infer product DB authority. |
| User deletion vs history | Some User relations cascade; many creator/updater fields are scalar. | Define deactivation/retention and preserve historical IDs. |

No auth behavior was changed.

## 11. Company Provisioning Analysis

### Current implementation

- `src/modules/workspace/companies/workspace-companies.service.ts` creates/updates company and unit state and uses `$transaction` for several lifecycle operations.
- Company creation imports billing/reference/storage and Accounting default seed helpers. It creates company/head office/membership/role/subscription-related records and initializes Accounting defaults against the same DB/client. The exact operations vary; do not assume every workflow is one universal transaction.
- `prisma/company-bootstrap/company-bootstrap.registry.ts` audits subscription readiness and head-office existence and inspects defaults using `Prisma.TransactionClient`. It covers COA/default accounts, terms, item variations/categories, payment types, discounts, services, responsibility centers, banks, warehouses, transaction number sequences and signatories, with counts and repair reporting.
- `prisma/provisioning/provisioning.runner.ts` provisions module/system catalogs, party entity types, plan-system links, tax/tax posting rules and a version/checksum record.
- Separate scripts seed default banks, COA, warehouse, UOM, terms and maintenance catalogs, plus reference data/admin/test fixtures.

| Future Core responsibility | Future Accounting responsibility |
|---|---|
| Company, CompanyUnit/head office, Membership, roles, platform access, product/subscription assignment | COA/default accounts, accounting settings, banks, warehouses, items/categories/attributes, UOM, terms, payment/collection/disbursement defaults, sequences, signatories |

Future separation requires preserved company IDs, idempotency keys/uniqueness, retry-safe default creation, detectable partial completion, existing-company compatibility and a repair/compensation procedure. Start with read-only audit/count checks and make product provisioning independently idempotent. Current code does not by itself justify adding queues, event buses or provisioning tables. Decide whether onboarding may return before Accounting defaults are ready and how partial companies are presented.

## 12. Subscription and Billing Analysis

### Current

- `SubscriptionPlan`, price/usage/discount records, plan-to-module/system links and system/module/sidebar catalogs describe access.
- `CompanySubscription` stores company plan/status/date state. `CompanyAccessResolver` selects usable subscriptions; `EntitlementService`, `PermissionService` and `SidebarBuilder` compute modules, permissions and navigation.
- `modules/billing` is SaaS billing: PayMongo checkout, customer/payment methods, payment attempts, subscription invoices, webhook events and subscription transitions. Webhook/payment application paths use Prisma transactions.
- Onboarding selects plans and gathers billing/company details. Subscription states affect authentication and product access.
- `src/modules/sales/billing*` and schema `BillingInvoice`/`BillingStatement` are customer accounting workflows, not SaaS subscription billing.

### Product assumptions and preserve list

The catalog, entitlement lookup and Company subscription currently share a single relational graph/client. Existing behavior to preserve includes PayMongo webhook signature/raw-body processing, duplicate/replayed event safety, payment-attempt reconciliation, invoice/payment links, trial/renewal/cancellation handling, status windows and current frontend/API contracts. The current schema does not establish product-level subscription composition, bundle pricing or mix-and-match rules.

Before redesign decide: billing account/payer model; separate subscriptions vs bundle components; upgrade/downgrade/proration/discount rules; how Core entitlements reflect product state; SaaS invoice/tax ownership; acceptable delay from webhook payment to API access. Do not redesign billing DB or modify PayMongo now.

## 13. Shared Infrastructure Analysis

| Candidate | Current evidence | Phase 1 recommendation |
|---|---|---|
| Config, logging, exceptions | `src/config`, `app.setup.ts`, global filter; runtime relies on `APP_ENV`. | Keep root-level; package only after a second app consumes a stable contract. |
| Auth context/guards/decorators | `src/common/access`, `guards`, `decorators`, `interfaces`. | Stabilize contracts; Accounting must not import Core Prisma-backed resolver. |
| Storage adapters | `src/storage`, avatar/company/onboarding/OCR consumers. | Candidate package after auth/storage ownership is explicit. |
| DTO/money/date helpers | `src/common/utils`, DTOs and validation libraries. | Leave local until real multi-app reuse; don't package all `common/`. |
| Prisma service/client | One generated schema/client used everywhere. | Keep in Phase 1; later each DB schema needs explicit generation and ownership. |
| Health/OpenAPI | `src/modules/health`, `src/openapi.ts`, app setup. | Reuse bootstrap now; define per-app contracts later. |
| OCR/AI/notifications/reports/approvals | Current logic often references Accounting modules/documents/access. | Keep product-owned unless implementation shows stable platform-wide responsibility. |

`docs/agents/guides/ARCHITECTURE_MODULARITY_GUIDE.md` and `BACKEND_INTEGRATION_GUIDE.md` describe patterns but do not establish persistence boundaries.

## 14. Module Dependency Map

```mermaid
flowchart LR
  FE[Separate frontend repository] --> API[Nest API /api/v1]
  API --> Auth[Auth and access control]
  Auth --> Core[User / Company / Membership / Subscription / Catalog / Roles]
  API --> Features[Accounting feature modules]
  Features --> Prisma[Global PrismaService]
  Auth --> Prisma
  Features --> Shared[Common helpers / storage / reference data]
  Billing[PayMongo billing/webhooks] --> Prisma
  Onboarding[Onboarding/company bootstrap] --> Prisma
  Prisma --> DB[(One PostgreSQL database)]
```

`AppModule` composes aggregate AP, cash, receipt, journal, purchasing and sales modules plus leaf features. Global Prisma is the dominant dependency; auth/access, `@prisma/client` enums/types, module helpers and nested writes cross feature directories. Onboarding/workspace directly invokes platform and Accounting behavior. `src/common` mixes stable contracts with access, entitlement, subscription and tax logic, so it cannot be moved wholesale. A complete circular-dependency graph was not established here; folder layout is not evidence that no cycles exist. Potential minimal package candidates are stable environment/HTTP contracts and auth context types after design, not every shared utility.

## 15. Prisma Migration Assessment

### Current workflow

One schema/history, `prisma.config.ts`, one generated client and PostgreSQL migration lock. Local development exposes `migrate dev`; shared/staging/production use guarded `migrate deploy`, migration verification and status checks. The staging deploy currently runs npm install, Prisma generate, build, migration deploy, platform provisioning, company-bootstrap repair, migration status, then PM2 restart. `database-guard.cjs` validates env/host/database/production confirmations. Preserve these safeguards. Existing SQL is PostgreSQL-specific; `custom-migration-sql-audit.txt` and migration-history repair docs are context, not alternate active histories.

### Safe future transition (not Phase 1)

1. Freeze writes or establish a consistent snapshot; back up source and prove restore; capture migration status/checksums/counts.
2. Agree ownership and inventory explicit FKs, scalar IDs, enums, views/raw SQL and tenant checks.
3. Retain legacy migrations immutable. Create reviewed Core/Accounting schemas and histories only after baseline procedure is agreed. Do not falsely mark all legacy migrations applied to empty targets without a documented baseline.
4. Copy each ownership graph from a consistent snapshot, preserving all existing IDs, timestamps, JSON, enum values and company/user/unit references. Keep source DB during validation/rollback window.
5. Remove only agreed cross-domain FKs after orphan checks. Keep fields/types/values stable where possible. No identifier regeneration.
6. Advance PostgreSQL sequences above copied IDs; verify serial/identity/BigInt defaults.
7. Validate row counts, uniqueness, nullability, composite tenant invariants, FK/orphan checks, balances, numbering, webhook replay, and read paths.
8. Back up both targets before cutover; route one API at a time; avoid dual writes without a complete reconciliation design; define freeze, rollback and point-of-no-return.

Prisma transactions cannot span Core and Accounting DBs. Keep accounting posting wholly in Accounting. Make onboarding/product provisioning retryable and auditable later. Before cutover, rollback can discard target and leave source app untouched. After new writes begin, rollback requires a write freeze and reverse/forward reconciliation; switching PM2 back alone risks losing writes. No migrations, SQL, databases or field changes were created/run here.

## 16. API Compatibility Assessment

- Global prefix `/api`, URI versioning; current controllers commonly use version 1, yielding `/api/v1/...`.
- Swagger `/api/docs` and `/api/docs-json`; `OPENAPI_ENABLED` can enable production docs, otherwise enabled outside production.
- Raw body is captured in `main.ts`; PayMongo webhook signature behavior depends on it.
- Keep auth login/company switching, profile/workspace, entitlements/navigation, onboarding, billing/webhooks, Accounting document routes, payloads, enums, errors, pagination and money/date formats stable while routing compatibility is established.
- The frontend is separate; host/base URL, token audience/claims, CORS, Swagger and webhook URL changes need coordinated frontend/deployment review.

No route, DTO or auth changes were made.

## 17. Deployment Compatibility Assessment

| Surface | Current implementation | Constraint for refactor |
|---|---|---|
| Staging workflow | `.github/workflows/deploy-staging.yml`: self-hosted Windows; checkout SHA; `npm ci`; Prisma generate/build/migrate/provision/repair/status; PM2 restart/save. | Keep order and explicit paths; don't let workspace install run seed/migrate implicitly. |
| PM2 | `ecosystem.config.cjs`: `dist\\src\\main.js`, Windows cwd `I:\\Gr8BooksNeo\\apps\\backend-shared-dev`, process `gr8booksneo-backend-shared-dev`, port 3002. | Preserve artifact/process/path until reviewed deployment change. |
| IIS | `web.config` proxies to `http://localhost:3002/{R:1}`. | Preserve routes and health path. |
| Health | Post-deploy workflow checks `:3002/api/v1/health` internally and public endpoint. | Keep health route/response. |
| Advisory CI | Watches `src`, tests, Prisma, scripts and root configs; analysis expects root `tsconfig.json`. | Update path filters only alongside moves; retain quality/security checks. |
| Node | Local Node 22.17.1; workflow helper jobs specify Node 24; staging host runtime not discoverable here. | Decide supported runtime across environments before migration. |
| Environment | `.env.example`/`env.staging.example` define one DB URL/direct URL and auth/storage/PayMongo settings; guards require environment and DB allowlist. | Keep current names through Phase 1; future per-app DB URLs require guard and secret changes. |

PM2/IIS files are Windows-specific; no Docker deployment config was observed.

## 18. Refactoring Risk Register

| Severity | Description and affected areas | Mitigation | Validation |
|---|---|---|---|
| **CRITICAL** | Cross-DB company/user/unit FK and cascade behavior disappears (`schema.prisma`, transaction models). | Preserve IDs; inventory relations and define deletion/validation policy before split. | Orphan checks, foreign tenant/unit tests, parity and lifecycle checks. |
| **CRITICAL** | Tenant isolation/auth regresses (`company-access-resolver`, access control, guards, feature services). | Core remains identity authority; Accounting validates trusted context and scopes every query/write. | Cross-tenant, stale membership, switch, branch restriction and Super Admin negative tests. |
| **CRITICAL** | Posting/doc transitions become non-atomic (AP, cash, sales, journal). | Keep posting aggregate in one Accounting DB transaction. | Posting regression tests, balancing checks, failed-write rollback. |
| **CRITICAL** | Company bootstrap partially commits or duplicates defaults (workspace companies, onboarding, bootstrap registry, seeders). | Idempotent Core and Accounting operations, safe retries and explicit partial-state repair. | Repeat/retry/failure injection and duplicate/default-count checks. |
| **CRITICAL** | Billing/webhook/payment diverges from entitlement (`modules/billing`, resolver). | Keep payment transitions together initially; preserve raw body, idempotency and reconciliation. | Duplicate/out-of-order webhook and entitlement transition tests. |
| **HIGH** | Migration histories drift or baseline skips changes (`prisma/migrations`, config, deploy). | Retain legacy history; reviewed target baseline, backup/restore proof and explicit ownership. | Migration status/schema diff/checksums/restore rehearsal. |
| **HIGH** | IDs or transaction counters regress. | Preserve IDs/counters and advance sequences above max; keep unique scopes. | Sequence and concurrent-number checks. |
| **HIGH** | Product plan/permission catalog mismatch. | Preserve catalog IDs/codes; define entitlement contract first. | Catalog parity and plan-permission route tests. |
| **HIGH** | Frontend/API/auth/deployment contract breaks. | Preserve routes/payloads/token behavior; coordinate frontend and webhook URLs. | OpenAPI diff and contract smoke tests. |
| **HIGH** | Global Prisma/import/type dependency breaks during moves. | Boundary map, small moves, compatibility exports; compile each step. | Build/typecheck/unit/lint after each change. |
| **MEDIUM** | Tax/address/reference/preferences duplicate or inconsistent. | Decide source of truth and versioning by actual consumer. | Catalog parity/version and API tests. |
| **MEDIUM** | CI misses moved files or artifact changes. | Keep root deployment shape and explicitly update filters/config only after proof. | CI path checks, clean build, staging health and rollback. |
| **LOW** | Broad move obscures Git history. | Small `git mv`-based commits separate from behavior changes. | Rename-aware diff and build-output review. |

## 19. Repository Restructuring Options

| Option | Complexity/imports | Build/Prisma/tests | Git history/rollback | Deployment and solo-developer fit |
|---|---|---|---|---|
| **A: move monolith to `apps/legacy/`** | High initial path/config churn across Nest, TS, scripts, tests, workflows. | Prisma paths/client and import/test resolution all move together. | Large rename is visible but coupled breakage makes rollback multi-file. | Names a bridge but extracts no domain; risky first step with root-based PM2/CI. |
| **B: move monolith to `apps/accounting/`** | Similar high churn, and semantically mislabels embedded Core auth/billing/onboarding. | Same Prisma/import risk plus unclear Core location. | Makes domain history misleading; later Core carve-out is another broad move. | Poor fit; falsely implies app boundary. |
| **C: retain `src/`, add workspace config and future boundaries incrementally** | Lowest initial churn; metadata/scripts first. | Current Nest/Prisma/tests remain baseline; prove workspace before generated clients/source roots change. | Small focused changes and simple revert. | Best fit for one developer and current root deployment; delays extraction until tooling is proven. |

## 20. Recommended Phase 1 Approach

**Recommend Option C.** Keep the root application as the only deployed app while adding workspace capability and documenting ownership. Retain `src/`, generated Prisma client, current schema/history, root commands and `dist/src/main.js` during early milestones. Revisit `apps/legacy` only if later extraction needs a compatibility bridge and its build/deploy path can be independently validated.

The current toolchain and deploy expect root paths; ownership seams are not yet clean because auth/onboarding/provisioning cross platform and Accounting data; and small, reversible steps fit a solo developer. Phase 1 is repository/workspace preparation only. It does not split databases or add Payroll/CRM apps.

## 21. Detailed Phase 1 Milestones

All validation examples below are existing commands unless marked proposed. Database mutators are not part of these milestones.

| Milestone | Objective / likely files | Steps / dependency | Validation / expected result | Rollback / completion |
|---|---|---|---|---|
| **1. Freeze compatibility baseline** | `package.json`, lockfile, Nest/TS config, workflows, PM2, OpenAPI, docs. | Clean start; capture scripts, runtime, artifact, OpenAPI and deployment target. Confirm supported Node version. | Clean-checkout `npm ci`, build, typecheck, full unit suite, lint and Prisma validate with explicit env; compare OpenAPI. Root artifact still builds. | Revert baseline-only docs/config. Complete when checks and deployment artifact are repeatable and failures classified. |
| **2. Add minimal workspace metadata, no source move** | Root `package.json`, lockfile only if workspace requires it, docs. | Decide root package vs named workspace; add npm workspace declaration only; keep scripts as compatibility aliases; no packages/dependencies without immediate need. Depends on 1. | Clean `npm ci`, existing build/typecheck/test/lint, `npm ls`; no dependency churn. | Revert workspace metadata/lockfile. Complete when install/commands still behave as before. |
| **3. Make tooling workspace-ready** | `nest-cli*.json`, `tsconfig*.json`, Jest config/scripts. | Document future per-app config pattern; keep `sourceRoot: src`, output paths, test root and aliases. Any new command must produce the same app. Depends on 2. | Build/typecheck/unit/lint and confirm `dist/src/main.js` and Prisma client imports. | Revert focused config. Complete when current artifact is unchanged. |
| **4. Map domain/dependency contracts** | Architecture docs only; no source moves. | Record ownership, FKs/scalar IDs, enums, tenant claims, imports and transaction limits; select Core-to-Accounting trusted context contract. Don't extract all `common/`. Depends on implementation review. | Source-backed review and explicit ownership/decision for each model/module. | Revert docs only. Complete when boundary map is reviewable and signed off. |
| **5. Keep CI/deploy workspace-aware** | `.github/workflows/*`, PM2/IIS only if justified, root scripts. | Preserve runner path, process name, `dist/src/main.js`, port, health path and migration order. Update path filters only when needed; add non-mutating checks. Depends on 2–4. | Workflow review, clean build, normal staging deployment and internal/public health checks; documented PM2 rollback. | Revert workflow/config; redeploy prior SHA if staging fails. Complete when existing deploy and quality checks both pass. |
| **6. Approve next extraction slice** | Decision record/runbook; no DB changes. | Decide root/legacy/first app boundary and choose a low-coupling leaf after actual relations/imports review. Define acceptance and rollback. Explicitly defer DB split. Depends on 1–5. | Dependency review, build/test/deploy proof and API contract plan. | Revert decision record. Complete when one small implementation slice is reviewable and approved. |

**Phase 1 completion gate:** existing app still starts/deploys with same API/artifact; workspace commands and CI are repeatable; staging health passes; schema/history/DB settings remain unchanged; and any later app move has a reviewed ownership map and rollback. Database separation remains a later phase.

## 22. Validation Results

Commands were inspected before execution. No migrations, `db push`, reset, seed, provisioning, repair, database data operations or dependency installation were run.

| Validation | Result |
|---|---|
| `npm run build` | **PASS**, exit 0 (`nest build`). |
| `npm run typecheck` | **PASS**, exit 0 (`tsc --noEmit -p tsconfig.json`). |
| `npm test -- --runInBand` | **PASS**: 199 suites, 935 tests, 0 snapshots; 38.771 seconds. Output includes expected mocked OCR/payment failure cases; suite exit 0. |
| `npm run lint:check` | **PASS**, exit 0; check mode, no `--fix`. |
| `npm run db:validate:local` | **PASS**: Prisma loaded `prisma/schema.prisma` and reported schema valid. Wrapper approved only `prisma validate`; no DB connection or mutation. |
| `git diff --check` before document | **PASS**. |
| PostgreSQL server/connectivity | **Not checked**; local `psql` client says 18.3, no server inference. |
| e2e | **Not run**; full unit suite was run; e2e config may need live services. |

## 23. Open Questions and Decisions

1. How will Core authority for CompanyUnit and branch permissions be checked by Accounting: signed per-request context, API call, or controlled cache?
2. Should `Party.userId` remain a logical reference to Core User or become a stable external identity key?
3. Who owns `Tax`, `PartyEntityType`, address/PSGC, `AuditLog`, table preferences and common report metadata?
4. What company deactivate/delete policy replaces current Core-to-Accounting cascades?
5. If Core onboarding succeeds but Accounting defaults fail, is the company blocked, partially accessible or repaired before completion?
6. What are product-level entitlement rules for separate plans, bundles, discounts, trials, renewal and suspension?
7. Who owns Accounting approvals, OCR settings, reports, AI and storage policy? Several are product-specific in current code.
8. Will existing API paths remain on one host/gateway for the separate frontend, or will frontend base URLs/auth audience change?
9. What Node version is supported locally, in CI and deployment? Local Node 22 differs from workflow Node 24; staging runtime is unknown.
10. What is production PostgreSQL version, backup/restore procedure, maintenance window and cutover/rollback allowance? No DB was accessed.
11. Should root npm package remain root app or become a named workspace? Keep choice compatible with existing root commands.

## 24. Files Reviewed

### Source and config

- `package.json`, `package-lock.json`, `.gitignore`, `README.md`
- `nest-cli.json`, `nest-cli.dev.json`, `tsconfig.json`, `tsconfig.build.json`, `prisma.config.ts`
- `src/main.ts`, `src/app.module.ts`, `src/app.setup.ts`, `src/openapi.ts`
- `src/prisma/prisma.module.ts`, `src/prisma/prisma.service.ts`
- `src/common/access/company-access/company-access-resolver.service.ts`, `src/common/access/access-control.service.ts`, `src/common/guards/permissions.guard.ts`, `src/modules/auth/strategies/jwt.strategy.ts`
- `src/modules/auth/`, `src/modules/workspace/companies/`, `src/modules/workspace/users/`, `src/modules/company/`, `src/modules/billing/`, `src/modules/onboarding/`, module registrations and major Accounting workflows under `src/modules/`
- `prisma/schema.prisma`, `prisma.config.ts`, `prisma/migrations/migration_lock.toml`, migrations, `prisma/seed.ts`, `prisma/seeds/`, `prisma/scripts/`, `prisma/provisioning/`, `prisma/company-bootstrap/`
- `scripts/`, especially environment loader and DB guard; `.env.example`, `env.staging.example`
- `.github/workflows/deploy-staging.yml`, `staging-post-deploy-health.yml`, `backend-advisory.yml`, workflow inventory; `ecosystem.config.cjs`, `web.config`, `openapi.json`

### Existing documentation compared with source

- `docs/architecture/GR8_NEO_BACKEND_ARCHITECTURE_DISCOVERY.md` (dated 2026-10-07): useful previous monolith analysis, but its figures are stale for this checkout: it reports 118 models, 98 enums and 120 migration folders; current values are 136, 101 and 168. Its module count also needs revalidation against 89 current `*.module.ts` files (80 feature modules, 8 shared/infrastructure modules and the root `AppModule`).
- `docs/agents/platform/TENANT_DATABASE_PLAN.md`: proposed tenant/database ideas, not implementation proof or the approved Core/Accounting target.
- `docs/guides/database/PRISMA_WORKFLOW.md`, `docs/deployment/database/local-prisma-migration-history-repair.md`, `docs/deployment/database/staging-seed-workflow.md`
- `docs/deployment/provisioning/platform-provisioning-framework.md`, `platform-provisioning-review.md`, `docs/architecture/tenant-bootstrap/company-bootstrap-repair.md`, `legacy-company-subscription-repair.md`
- `docs/integrations/paymongo/paymongo-current-state-and-straight-payment-plan.md`, `paymongo-v1-route-standardization.md`
- `docs/agents/guides/ARCHITECTURE_MODULARITY_GUIDE.md`, `BACKEND_INTEGRATION_GUIDE.md`, `docs/security/access-control-security-review-2026-09.md`

No `AGENTS.md` applies to the backend root. The nearby `AGENTS.md` files are under `node_modules` or the separate frontend repository.
