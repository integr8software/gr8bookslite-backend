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
