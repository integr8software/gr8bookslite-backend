# Receipt detail import header mapping

The shared `/cash-disbursement/disbursement-voucher/import/analyze` endpoint accepts receipt module codes `OR`, `CR`, `AR`, and `PVR`. It checks CREATE permission for the supplied code and maps receipt headers to Collection Type, Party Name, Gross Receipt, Particulars, Reference, and Responsibility Center. The endpoint receives headers only; row values remain in the frontend preview.

Regression cases for `CR`, `AR`, and `PVR` are in `src/books/cash-disbursement/disbursement-voucher/disbursement-voucher-import-analysis.service.spec.ts`. `PVR` is Provisional Receipt; `PR` remains Purchase Request.
