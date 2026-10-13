# OCR P1 Security Hardening and Shared Mapper Refactor

## Purpose

This change hardens the existing synchronous Gr8Books OCR path and removes duplicated frontend OCR mechanics without changing the provider, normalization, policy, or OCR Maintenance architecture. The existing Accounts Payable Voucher (APV), Cash Voucher (CV), Purchase Request (PR), and Purchase Order (PO) integrations remain module-specific. No additional transaction modules were added.

## Backend upload validation

`OcrService` now checks the uploaded buffer with `file-type` before tenant configuration lookup, Sharp, or Textract. It accepts only detected `application/pdf`, `image/jpeg`, and `image/png` content. The declared MIME must match the detected type; `image/jpg` is accepted as the JPEG alias. Filename extensions do not participate in validation. Unknown, unsupported, or mismatched content returns a generic `400` response without internal implementation details.

The existing 10 MiB upload ceiling is centralized in `src/modules/ocr/ocr-upload.config.ts` and continues to be applied by the multipart interceptor. The service also checks the actual in-memory buffer length. This matches the 10 MB synchronous document limit documented for [Amazon Textract AnalyzeExpense](https://docs.aws.amazon.com/textract/latest/APIReference/API_AnalyzeExpense.html). Textract supports TIFF as well, but this application intentionally continues to accept only PDF, JPEG, and PNG.

Security settings are application configuration, not OCR Maintenance business configuration. The detected MIME is passed to preprocessing and recorded in extraction metadata. No temporary files or S3 uploads are used.

## Image safety and preprocessing outcomes

The technical limits are centralized in `OCR_UPLOAD_CONFIG`:

| Setting | Limit | Reason |
| --- | ---: | --- |
| Upload size | 10 MiB | Existing application limit and synchronous Textract limit |
| Image width | 10,000 px | Bounds extreme single-axis images |
| Image height | 10,000 px | Bounds extreme single-axis images |
| Total image area | 40,000,000 px | Hard bound on decoded raster work while allowing high-resolution invoice scans |

The total-pixel ceiling accommodates approximately 600 dpi letter-size scans (~34 million pixels) while limiting decoded pixel memory to about 160 MB for a four-channel raster before processing overhead. The per-axis checks independently reject panoramas and tall strips. Sharp receives the pixel ceiling as `limitInputPixels`.

Before enhancement, Sharp reads metadata, checks both dimensions and total pixel count, and fully decodes the input with `stats()`. Invalid structure, failed decode, missing dimensions, or an exceeded safety bound becomes a controlled client error; Textract is not called. Only after that validation does optional enhancement run.

* PDF: preprocessing is intentionally bypassed; the original buffer is sent to Textract.
* Valid, safe JPEG/PNG: existing rotate, grayscale, normalize, and sharpen operations run.
* Safe image with an enhancement failure: a structured warning records the event and error code/name, then the original buffer is used.
* Invalid or unsafe image: rejected; it never takes the enhancement fallback path.

Logs do not include image bytes, OCR text, or file contents. The uploaded source buffer is not mutated or copied for content sniffing. Safe images are decoded once for validation and again for enhancement; this extra decode is the cost of distinguishing corruption from an optional enhancement failure.

## Frontend shared utilities and mapper boundaries

`app/src/services/ocr/OcrMapperUtils.ts` contains generic mechanics shared across the four transaction mappers:

* OCR/supporting attachment selection and successfully scanned OCR document resolution;
* type-safe OCR attachment purpose/status constants;
* finite OCR numeric parsing and numeric two-decimal money rounding;
* default-date-aware eligibility for OCR date replacement;
* shared party address formatting; and
* replacement of prior OCR-generated rows while retaining manual rows.

`normalizeDateToIso` in the existing shared date utility remains the date parser. The mapper functions remain `AccountsPayableVoucherOcrMapper`, `CashVoucherOcrMapper`, `PurchaseRequestOcrMapper`, and `PurchaseOrderOcrMapper`; supplier/payee behavior, accounting fields, tax handling, item construction, calculations, and form updates remain local to each module.

CV stores its header amount as a string, so the mapper formats the shared rounded numeric result as a two-decimal string at that boundary. APV, PR, PO, and detail rows continue to receive numbers. The application’s transaction calculations remain authoritative.

One OCR attachment can populate eligible header fields and detail rows. Multiple OCR attachments continue to leave single-document header mapping disabled and produce rows for completed OCR documents. Supporting attachments do not count as OCR documents. Prior OCR-generated rows are regenerated from the active OCR attachments; manual detail rows are retained. APV and CV rows now carry `sourceDocumentId`, `sourceDocumentName`, and `isOcrGenerated` metadata, matching the traceability already present in purchasing item rows.

APV and CV API adapters explicitly map transaction detail DTO fields, so these extra OCR provenance fields stay in form state and are not sent to the transaction API. They support traceability and safe row regeneration while the form is being edited; the existing transaction API does not persist row-level OCR provenance. OCR source extraction remains attached to the client-side transaction attachment state as before.

Date fields use a default-today policy because new forms initialize these fields to today: OCR may replace that untouched default, but a different existing date is treated as user-entered and retained. The form model does not expose a touched-state marker, so a user-entered date equal to today cannot be distinguished from the default.

## UOM investigation

Both PR and PO OCR mappers had used `uom: (item as { uom?: string }).uom || "PC"` for extracted line items and literal `"PC"` for fallback rows. The cast hid that the OCR line-item DTO has no UOM field. The purchasing forms store UOM as a string and expose selectable options; selecting an item can supply its maintained UOM, but Textract does not currently provide a trustworthy UOM mapping in this integration.

OCR-generated PR/PO rows now set UOM to an empty string. The user must select a valid UOM during review. Existing blank form defaults and item-master selection behavior are unchanged; no OCR path creates master data or inserts OCR text into an ID.

## Files created

* `src/modules/ocr/ocr-upload.config.ts`
* `app/src/services/ocr/OcrMapperUtils.ts`
* `app/src/services/ocr/OcrMapperUtils.test.ts`
* `docs/modules/ocr/OCR_P1_SECURITY_AND_SHARED_MAPPER_REFACTOR.md`

## Files modified

Backend:

* `package.json`, `package-lock.json` (direct `file-type` and `load-esm` dependencies)
* `src/modules/ocr/ocr.service.ts`, `src/modules/ocr/ocr.service.spec.ts`
* `src/modules/ocr/processors/ocr-image-preprocessor.service.ts`
* `src/modules/ocr/processors/ocr-image-preprocessor.service.spec.ts`

Frontend:

* `app/src/services/ocr/mappers/AccountsPayableVoucherOcrMapper.ts` and its test
* `app/src/services/ocr/mappers/CashVoucherOcrMapper.ts` and its test
* `app/src/services/ocr/mappers/PurchaseRequestOcrMapper.ts` and its test
* `app/src/services/ocr/mappers/PurchaseOrderOcrMapper.ts` and its test
* `app/src/types/modules/accounts-payable/accounts-payable-voucher/AccountsPayableVoucherTypes.ts`
* `app/src/types/modules/cash-disbursement/cash-voucher/CashVoucherTypes.ts`

`load-esm` is used with the ESM-only `file-type` package, following Nest's CommonJS interoperability pattern. No AWS credentials, provider settings, or deployment files were changed.

## Tests and verification

Backend regression/security coverage includes valid JPEG/PNG/PDF; MIME spoofing and mismatch; unsupported bytes; corrupted JPEG; normal image dimensions; excessive width, height, and total pixels; PDF bypass; image enhancement; unchanged-source fallback; and preventing unsafe images from reaching Textract.

Frontend utility coverage includes attachment purpose/status filtering, numeric parsing, money rounding type, date replacement eligibility, party-address formatting, and retention of manual rows. Each of APV, CV, PR, and PO retains module-level tests for single/multiple documents, supporting attachments, confidence/autofill behavior, manual fields/rows, and OCR traceability. PR/PO tests also assert blank OCR UOM.

Verification results:

* Backend OCR and OCR Maintenance regression suites: **9 suites, 76 tests passed** with `NODE_OPTIONS=--experimental-vm-modules npx jest src/modules/ocr src/modules/system-administration/ocr-maintenance --runInBand`.
* Frontend shared utility: **4 tests passed**; APV: **11**; CV: **6**; PR: **7**; PO: **7**. All were run from their existing Node `node:test` files through `ts-node` with the frontend TS path aliases registered.
* Backend `npm run typecheck`: **passed**.
* Backend `npm run build`: **passed**.
* Backend ESLint on changed OCR files: **passed**.
* Frontend ESLint on changed mapper, utility, test, and type files: **passed**.
* Frontend full `npx tsc --noEmit`: **blocked** by the unresolved `bwip-js/browser` import in `app/src/ui/modules/system-administration/customized-reports/utils/CustomizeReportCodeUtils.ts:1`.
* Frontend `npm run build`: **blocked by the same unrelated missing `bwip-js/browser` module**.

The frontend test counts total **35 passed** across the shared utility and four transaction mapper suites.

The frontend project has no checked-in test script; mapper tests use the repository's existing Node `node:test` files through the installed TypeScript runner. The ESM detector requires Jest to run with `NODE_OPTIONS=--experimental-vm-modules` on the current Node/Jest combination; this is also the compatibility guidance used by Nest's own `FileTypeValidator`.

## Performance and limitations

Uploads stay in memory. Content sniffing uses the existing buffer without making a second whole-file copy. Sharp checks the pixel limit before raster processing and transformation. The explicit full decode adds work before enhancement but is required to reject corrupt images rather than accidentally falling back to Textract.

PDF validation identifies content by its file signature; full PDF structural/password validation remains delegated to Textract. `file-type` is a signature detector, not a complete file-structure validator. Image content is fully decoded by Sharp.

## Deferred work

The following remain outside P1: a config-driven backend normalizer registry; deeper runtime validation/type hardening of field rules; broader mapper decomposition; party lookup Map optimization; restructuring OCR Maintenance defaults by accounting domain; real-AWS full-pipeline tests; additional OCR modules; decimal.js/big.js; DB-driven transformation mappings; Cash Disbursement; and General Journal OCR integrations.
