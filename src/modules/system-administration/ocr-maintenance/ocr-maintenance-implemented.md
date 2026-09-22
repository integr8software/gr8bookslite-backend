# OCR Maintenance Backend Persistence & Architecture Reference

Last Updated: 2026-09-15  
Target Environment: Gr8Books Neo Backend (`gr8bookslite-backend`) & Frontend (`gr8bookslite-frontend`)  
Status: **Implemented, Migrated & Verified**

---

## 1. Overview & Separation of Responsibilities

The **OCR Maintenance** module in Gr8Books Neo operates under **System Administration** as a dedicated **Policy & Configuration Layer**.

### Key Principles:
1. **Policy Only, Not Extraction**: OCR Maintenance manages the rules, confidence thresholds, auto-fill toggles, review policies, and field extraction mappings for counterparty-received documents (APV, GR, PCV, RFP, SI). It does **not** invoke AWS Textract, store raw image/PDF uploads, or parse scanned documents.
2. **No Auto-Posting**: OCR confidence and auto-fill govern form pre-population only. OCR never automatically approves, posts, or commits financial accounting entries to the ledger.
3. **Company-Scoped, Branch-Neutral**: All OCR configurations belong strictly to the tenant company (`Company`). Branch switching in the application shell preserves identical OCR policy.

---

## 2. Prisma Database Schema & Migration

### 2.1 Model Definition: `OcrModuleConfig`

Located in `prisma/schema.prisma`:

```prisma
model OcrModuleConfig {
  id                         String   @id @default(uuid()) @db.Uuid
  companyId                  Int      @map("company_id")
  moduleCode                 String   @map("module_code") @db.VarChar(30)
  moduleName                 String   @map("module_name") @db.VarChar(120)
  documentType               String   @map("document_type") @db.VarChar(150)
  category                   String   @db.VarChar(80)
  ocrEnabled                 Boolean  @default(true) @map("ocr_enabled")
  reviewPolicy               String   @default("Always Require Review") @map("review_policy") @db.VarChar(60)
  defaultConfidenceThreshold Int      @default(85) @map("default_confidence_threshold")
  extractLineItems           Boolean  @default(true) @map("extract_line_items")
  status                     String   @default("Active") @db.VarChar(30)
  fieldRules                 Json     @map("field_rules")
  createdByUserId            Int?     @map("created_by_user_id")
  updatedByUserId            Int?     @map("updated_by_user_id")
  createdAt                  DateTime @default(now()) @map("created_at")
  updatedAt                  DateTime @updatedAt @map("updated_at")
  company                    Company  @relation(fields: [companyId], references: [id], onDelete: Cascade)

  @@unique([companyId, moduleCode], map: "ocr_module_configs_company_id_module_code_key")
  @@map("ocr_module_configs")
}
```

### 2.2 Indexing & Tenancy Enforcement
- **Composite Unique Index**: `@@unique([companyId, moduleCode])` enforces at the database level that each target module (e.g. APV, GR) has at most one configuration per company.
- **No Redundant Index**: Because `company_id` is the leading column of the composite unique index, PostgreSQL indexes `company_id` automatically. No duplicate index was created on `company_id`.

### 2.3 Migration Details
- Migration Name: `20260915150000_add_ocr_module_configs`
- File: `prisma/migrations/20260915150000_add_ocr_module_configs/migration.sql`
- Status: **Applied and verified in PostgreSQL**.

---

## 3. Backend Endpoints & REST Architecture

All endpoints are hosted under `/api/v1/system-administration/ocr-maintenance` and guarded by `JwtAuthGuard`.

| Method | Route | Description | Auth Required |
| :--- | :--- | :--- | :--- |
| `GET` | `/system-administration/ocr-maintenance` | List all OCR configs for active company. (Lazily initializes defaults if empty). | Member / Admin |
| `GET` | `/system-administration/ocr-maintenance/:id` | Get single OCR configuration record by UUID. | Member / Admin |
| `POST` | `/system-administration/ocr-maintenance` | Create a new module configuration. | Admin |
| `PUT` | `/system-administration/ocr-maintenance/:id` | Full update of existing module configuration. | Admin |
| `PATCH` | `/system-administration/ocr-maintenance/:id/status` | Update configuration status (`Active` / `Inactive`). | Admin |
| `DELETE` | `/system-administration/ocr-maintenance/:id` | Delete an OCR module configuration. | Admin |
| `POST` | `/system-administration/ocr-maintenance/reset` | Reset company's configurations to system defaults. | Admin |

---

## 4. Tenancy, Security & Lazy Default Initialization

### 4.1 Tenancy Enforcement
1. **Never Trust Client Company ID**: `companyId` is resolved server-side from `getActiveCompanyId(user)` via the validated JWT token session.
2. **Membership Check**: `ensureActiveCompanyAccess(this.prisma, user, companyId)` validates that the user is an active member of the company.
3. **Admin Privilege Check**: Write endpoints require company admin role via `ensureActiveCompanyAdminAccess(this.prisma, user, companyId, ...)`.

### 4.2 Lazy Initialization Strategy
When `findAll` or `findOne` is called:
1. If the database returns 0 records for `companyId`:
2. The service lazily seeds the 5 baseline configurations (`APV`, `GR`, `PCV`, `RFP`, `SI`) from `SystemDefaultOcrModuleConfigs`.
3. The newly persisted records are returned immediately.
4. Subsequent calls read directly from the database without re-seeding.
5. No manual database migration or seed script is required for existing or newly created companies.

---

## 5. DTO Validation & Business Rules

Located in `src/modules/system-administration/ocr-maintenance/dto/`:

- **Confidence Threshold Validation**:
  - `defaultConfidenceThreshold`: `@IsInt()`, `@Min(50)`, `@Max(100)`
  - Each field rule `confidenceThreshold`: `@IsInt()`, `@Min(50)`, `@Max(100)`
  - Values below 50 or above 100 are strictly rejected.
- **Review Policy Validation**:
  - Must be one of: `'Always Require Review'`, `'Review Low-Confidence Fields'`, `'Standard Review'`.
- **Category Validation**:
  - Must be one of: `'Accounts Payable'`, `'Inventory'`, `'Cash Management'`, `'Purchasing'`, `'Sales'`.
- **Field Data Type Validation**:
  - Must be one of: `'text'`, `'currency'`, `'date'`, `'tin'`, `'number'`, `'table'`.
- **OCR Enabled Rule**:
  - When `ocrEnabled === true`, at least one field rule in `fieldRules` must have `extractionEnabled === true`. Otherwise, returns `400 Bad Request`.
- **Duplicate Prevention**:
  - `P2002` Prisma unique constraint violations on `(company_id, module_code)` return `409 Conflict` with a user-friendly error message.

---

## 6. Frontend API Integration

### 6.1 Backend API Service (`OcrMaintenanceApi.ts`)
- Located at: `app/src/services/modules/system-administration/ocr-maintenance/OcrMaintenanceApi.ts`
- Uses `ApiClient` (`axios` with cookies/withCredentials, error interceptors, and deduplication).
- Exposes typed methods matching the backend REST endpoints.

### 6.2 Hook Migration (`useOcrMaintenance.ts`)
- Located at: `app/src/hooks/modules/system-administration/ocr-maintenance/useOcrMaintenance.ts`
- **Removed `localStorage` as the source of truth**:
  - No reading from or writing to `localStorage` for OCR records.
  - No competing persistence paths.
- **Asynchronous Data Lifecycle**:
  - Re-fetches data whenever `activeCompanyId` changes (multi-company support).
  - Maintains `isLoading`, `isRefreshing`, and `lastSyncedAt`.
  - Mutation handlers (`createConfig`, `updateConfig`, `toggleStatus`, `deleteConfig`, `resetToDefaults`) commit directly to the backend API.
  - Return signature of `useOcrMaintenance()` is 100% preserved, leaving all UI components (`OcrMaintenanceListPage`, `OcrMaintenanceFormPage`, etc.) completely unchanged.

---

## 7. File Inventory

### 7.1 Backend Files Created / Modified
- `prisma/schema.prisma` — Added `OcrModuleConfig` model and `Company.ocrModuleConfigs` relation.
- `prisma/migrations/20260915150000_add_ocr_module_configs/migration.sql` — Applied database migration.
- `src/modules/system-administration/ocr-maintenance/defaults/ocr-maintenance.defaults.ts` — System baseline defaults for APV, GR, PCV, RFP, SI.
- `src/modules/system-administration/ocr-maintenance/dto/save-ocr-module-config.dto.ts` — DTO with class-validator bounds and types.
- `src/modules/system-administration/ocr-maintenance/dto/save-ocr-module-config.dto.spec.ts` — DTO validation test suite.
- `src/modules/system-administration/ocr-maintenance/dto/update-ocr-status.dto.ts` — DTO for status toggle.
- `src/modules/system-administration/ocr-maintenance/dto/ocr-module-config-response.dto.ts` — Response DTOs with Swagger annotations.
- `src/modules/system-administration/ocr-maintenance/mappers/ocr-maintenance.mapper.ts` — Model to DTO mapper.
- `src/modules/system-administration/ocr-maintenance/ocr-maintenance.service.ts` — Business logic and Prisma operations.
- `src/modules/system-administration/ocr-maintenance/ocr-maintenance.service.spec.ts` — Unit test suite (10 tests).
- `src/modules/system-administration/ocr-maintenance/ocr-maintenance.controller.ts` — REST controller endpoints.
- `src/modules/system-administration/ocr-maintenance/ocr-maintenance.module.ts` — Module definition.
- `src/app.module.ts` — Registered `OcrMaintenanceModule`.

### 7.2 Frontend Files Created / Modified
- `app/src/services/modules/system-administration/ocr-maintenance/OcrMaintenanceApi.ts` — Frontend API client service.
- `app/src/hooks/modules/system-administration/ocr-maintenance/useOcrMaintenance.ts` — Replaced `localStorage` with API calls.
- `app/src/data/modules/system-administration/ocr-maintenance/OcrMaintenanceData.ts` — Cleaned up deprecated localStorage routines.

---

## 8. Verification Results

| Layer | Check | Result |
| :--- | :--- | :--- |
| **Database** | `prisma migrate deploy` | ✅ Successfully applied `20260915150000_add_ocr_module_configs` |
| **Database** | `npm run db:status:local` | ✅ Database schema is up to date |
| **Backend** | `npm run typecheck` | ✅ 0 compilation errors |
| **Backend** | `npm test -- src/modules/system-administration/ocr-maintenance` | ✅ 18 tests passed (DTO + Service) |
| **Backend** | `npx eslint src/modules/system-administration/ocr-maintenance` | ✅ 0 errors, 0 warnings |
| **Frontend** | `npx eslint ...ocr-maintenance...` | ✅ 0 errors, 0 warnings |
| **Frontend** | `npx tsc -p tsconfig.json` | ✅ 0 errors in OCR maintenance code |
