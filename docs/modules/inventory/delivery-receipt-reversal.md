# Delivery Receipt reversal

Reversing a posted Delivery Receipt restores the deliverable Sales Order qty and the warehouse stock exactly once, and records an audit event.

Example: SO line qty 4. DR-1 (qty 2) is posted, so the remaining qty is 2. Reversing DR-1 brings the remaining qty back to 4.

## Endpoint

`POST /v1/inventory/delivery-receipt/:id/reverse` with body `{ "reason": "..." }` (required, trimmed, max 500 characters).

## Rule

- Only a `Posted` DR can be reversed. Reversal sets it to `Cancelled` and stores `formValues.reversal = { reason, reversedAt, reversedByUserId }`.
- Reversal is final. A reversed DR cannot be edited (`PATCH /:id`) or change status (`PATCH /:id/status`): `A reversed Delivery Receipt cannot be changed.` Deliver again with a new DR.
- `Undo Posted` is removed. `PATCH /:id/status` from `Posted` to any other status is rejected: `Use Reverse to undo a posted Delivery Receipt.`
- Exactly once: the update is conditional on `status = 'Posted'` inside a Serializable transaction. A second or concurrent reversal returns 409 `Delivery Receipt {no} was already reversed.` and writes no audit event.
- Blocked while a non-cancelled, non-deleted Sales Invoice references the DR (`sales_invoice_delivery_receipts`): `Cancel Sales Invoice {no} before reversing this Delivery Receipt.`
- Business decisions (2026-11-20): reversal is a separate final action, invoiced DRs are blocked, and a reason is required.

## Permissions

Company admins always pass. Other users need the `DR` permission from their role; otherwise the API returns 403.

- Create: `DR:create`. Edit and other status changes: `DR:update`.
- Cancel, reverse, delete: `DR:cancel`. Reopening a cancelled DR: `DR:uncancel`.
- Reads are not restricted by `DR:view`, because Sales Order, Sales Quotation and Sales Invoice screens list DRs too.
- Default roles (2026-12-21): Super Administrator has full access; Billing Officer has view, create, update and export.

## Why the balance is restored

Nothing is decremented or incremented. Sales Order delivered qty (`getDeliveredQuantities` in `src/books/sales/sales-order/sales-order.service.ts`) and warehouse stock (`src/books/inventory/warehouse-stock/warehouse-stock-balance.ts`) are computed from `Posted` DRs only. Moving the DR to `Cancelled` removes it from both. The partial delivery balance check (`delivery-receipt-sales-order-balance.md`) does not count `Cancelled` DRs either.

## Audit trail

Written after the transaction commits, through `writeModuleAuditEvent`:

- `action`: `REVERSE`, `entityType`: `DeliveryReceipt`, `module`: `Delivery Receipt`
- `description`: `Delivery Receipt {no} was reversed. Deliverable qty restored to Sales Order {soNo}.`
- `metadata`: `reason`, `previousStatus: Posted`, `status: Cancelled`, `salesOrderNo`, `restoredQuantities` (for example `ITEM-A 2 PC; ITEM-B 1 BOX`), `restoredTotalQuantity`

It appears in the Delivery Receipt audit panel and in Workspace Audit Logs.

Tests: `delivery-receipt.service.spec.ts` (`reverse` block).

Stock deduction rules: `stock-deduction-source.md`.
