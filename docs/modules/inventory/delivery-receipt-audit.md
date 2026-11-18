# Delivery Receipt creation audit

Creating a Delivery Receipt writes one `CREATE` event to the core audit log after the Books transaction succeeds. The event uses the saved receipt ID, transaction number, status, company, and creating user. This lets the Workspace Audit Logs page and the Delivery Receipt audit panel show the creation immediately after their queries refresh.

The Sales Quotation, Sales Order, Sales Invoice, and Collection Receipt services also write creation events. Collection Receipt now writes its event after the Books transaction commits, so a rolled-back receipt does not leave a creation event. Sales Quotation no longer sends a second client-side activity event after its backend save; the backend remains the owner of its create, update, and delete audit events.

`delivery-receipt.service.spec.ts` asserts the creation event payload and that a duplicate Sales Order receipt is rejected before creation.
