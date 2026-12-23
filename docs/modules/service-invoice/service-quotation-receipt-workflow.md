# Service Quotation to Service Invoice and receipts

Service Invoice can reference a Service Quotation by its transaction number in `referenceNo`. When that number has the SQS prefix, Service Invoice create and update require a matching approved quotation in the same company and branch. The invoice remains an independent transaction with its own approval and posting lifecycle.

Collection Receipt Copy From accepts posted Service Invoices as `service-invoice` sources. It uses the invoice's receivable account, customer, currency, details, and remaining balance after posted Collection Receipt details. When the invoice references a Service Quotation, the candidate includes the SQS number and record ID for navigation. The source query enforces company, branch, CR create permission, and SVI view permission.

Official Receipt, Acknowledgement Receipt, and Provisional Receipt use their existing receipt contracts. Their frontend workflow links load a posted Service Invoice and prefill the receipt; this change does not add a cross-receipt shared settlement balance or a new persisted foreign key for those receipts.

## Service Invoice approval (2026-11-25)

Service Invoice uses Approval Management with module scope `SVI` (direct source `SVI-<id>`), the same pattern as Service Quotation.

- Save with `submitForApproval: true` (frontend Save): the invoice becomes `FOR_APPROVAL` when an active SVI approval rule with approvers matches its gross amount (`ApprovalManagementService.resolveServiceInvoiceSubmissionStatus`). Save as Draft keeps `DRAFT`.
- Approval Management lists `DRAFT` and `FOR_APPROVAL` Service Invoices. Approve sets `POSTED` (`postedAt`/`postedByUserId`) and requires a balanced SVI journal; disapprove sets `DISAPPROVED`; return sets `DRAFT`.
- The SVI journal header keeps `referenceType: 'SI'`; approval actions update its status through `getSourceJournalReferenceType`.
- Approval history in the SVI service reads scope `SVI` (previously `SI`, which is the Sales Invoice approval scope).
- The manual `updateStatus` transitions remain available.

## Invoice Information fields (2026-12-14)

- `transactionNo` is the SVI No. and `referenceNo` holds the source SQS number. `invoiceNo` keeps manual numbers saved earlier; the form no longer edits it.
- `customerPoNo` (`service_invoices.customer_po_no`) stores the customer's own purchase order number. Service Invoice has no Sales Order number and no header responsibility center; responsibility centers are per service line.
- `dateFrom` and `dateTo` (`service_invoices.date_from`, `date_to`) store the optional service period covered by the invoice. Date To cannot be earlier than Date From. They are independent of the invoice date and due date.
- Payment terms are resolved by `termId`, or by the `terms` name within the company. Only active, non-hour terms are accepted, except that an invoice keeps its saved term after the term is deactivated.
- When a term is set, the server computes the due date as SVI Date + term (`calculateTermDueDate`). Without a term, the submitted due date is stored.
