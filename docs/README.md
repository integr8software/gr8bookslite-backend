# Backend Documentation

Use this directory map to find backend documentation by purpose.

## Architecture

Long-term system design and architecture decisions.

- `architecture/ai-assistant/` - Neo AI module profiles, registered tools, database search, and controlled transaction architecture
- `architecture/billing/` - billing and payment-attempt architecture
- `architecture/currency-and-exchange-rate-standard.md` - currency options, company base currency, and exchange-rate rules for new modules
- `architecture/saas-entitlements/` - subscription-plan and entitlement architecture
- `architecture/sidebar/` - runtime sidebar and preference-delta architecture
- `architecture/tenant-bootstrap/` - company bootstrap and legacy tenant repair architecture

## Deployment

Environment setup, migration, provisioning, and storage deployment workflows.

- `deployment/database/` - database migration and staging data workflows
- `deployment/provisioning/` - platform provisioning framework and review
- `deployment/storage/` - VPS and filesystem storage deployment

## Guides

Day-to-day developer and operational guides.

- `guides/database/` - Prisma workflow and maintenance default seeders
- `guides/development/` - Git and development workflow
- `guides/operations/` - backend script reference
- `guides/quality/` - QA, Swagger, and Jest quality guidelines

## Security

Security reviews, authorization findings, and remediation plans.

- `security/access-control-security-review-2026-09.md` - static frontend/backend access-control audit and recommended authorization architecture

## Integrations

External service integration documentation.

- `integrations/paymongo/` - PayMongo current state, manual payments, staging audit, and route standards

## Modules

Feature-specific analysis, plans, verification, and reusable APIs.

- [Cash Advance](modules/cash-disbursements/cash-advance/CASH_ADVANCE_DOCUMENTATION.md) covers approval, release, liquidation, settlement, and the gross reimbursement regression.
- [PCF/RF Count Sheet](modules/cash-disbursements/pcf-rf-count-sheet/PCF_RF_COUNT_SHEET_DOCUMENTATION.md) covers the fund count, per-fund-type numbering, unreleased Disbursement Voucher checks, outstanding PCVs/RFs, check release and the approval-aware statuses.
- [Request for Payment](modules/cash-disbursements/request-for-payment/REQUEST_FOR_PAYMENT_DOCUMENTATION.md) covers the detail lines (aligned with Petty Cash Voucher), server-side VAT/EWT amounts, Copy From, and readiness checks.
- [Journal Voucher](modules/general-journal/journal-voucher/JOURNAL_VOUCHER_DOCUMENTATION.md) covers API contracts, journal posting, and source reservations.
- `modules/maintenance/` - Maintenance master documentation, submodule architecture, and reusable lookup APIs
- `modules/import-history/` - Shared Books import upload audit events and permissions
- `modules/system-administration/approval-management/` - Approval Management workflow rules, approval transactions, frontend contract, and backend status synchronization
- [Master Add-Ons](modules/system-administration/MASTER_ADD_ONS_DOCUMENTATION.md) covers the Super Admin module add-on catalog, company grants, entitlement merge, and billing totals.
- `modules/tax/` - tax and default-account APIs
- [Realtime](modules/realtime/README.md) covers the Socket.IO ticket flow, rooms, event contract and the staging IIS/PM2 deploy note.
- [Announcements](modules/announcements/README.md) covers the announcement lifecycle, recipient visibility rule, time handling, and read/acknowledge API.
- [Billing return and refund](modules/billing/return-and-refund.md) covers return requests, super-admin approval, PayMongo refunds, the refund balance, and the refund webhook.

## Agent Instructions

Implementation instructions and working specifications intended for coding agents and developers.

- `agents/guides/` - cross-cutting architecture and integration rules
- `agents/domains/` - auth, billing, onboarding, address, and tax domain instructions
- `agents/platform/` - database, DevOps, permissions, and tenant platform instructions
- `agents/modules/` - module-specific implementation instructions
