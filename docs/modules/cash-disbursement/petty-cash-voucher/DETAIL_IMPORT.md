# PCV detail import header mapping

The shared `POST /cash-disbursement/disbursement-voucher/import/analyze` endpoint accepts module code `PCV`. It checks the user's PCV CREATE permission and maps headers to Disbursement Type, Supplier/Payee (`party`), Particulars, Amount, and Reference. It receives headers only; row matching and import happen in the frontend.

The `PCV` aliases and permission scope are covered by the shared import analysis service and its header mapping spec at `src/books/cash-disbursement/disbursement-voucher/disbursement-voucher-import-analysis.service.spec.ts`.
