# Warehouse opening stock and Delivery Receipts

Warehouse Inventory Stock stores an opening quantity for each item and warehouse. Users with Warehouse Maintenance update permission can set it in the stock inquiry screen. The opening quantity cannot be less than the quantity already delivered from that item and warehouse.

On-hand quantity is calculated as opening quantity minus the quantities in active, Posted Delivery Receipts. Draft, For Approval, Disapproved, Cancelled, and deleted receipts do not consume stock. Cancelling a posted receipt restores on-hand quantity automatically because it no longer appears in the posted set. A repeated read or approval cannot deduct a receipt twice.

Before posting a Delivery Receipt, the server resolves each positive goods line to one company item and warehouse, requires an opening stock row, locks those rows, and rejects quantities above the available balance. Non-goods lines do not affect on-hand stock. Linked Sales Order lines are also checked against their ordered quantities. Posted receipt item, quantity, warehouse, and linked Sales Order allocations are locked against edits.

Sales Order reads calculate each line's delivered quantity from posted Delivery Receipts, then the client shows the quantity left to deliver. Header-only Sales Order edits preserve line IDs; line edits are blocked after a linked receipt posts.

Only posted Delivery Receipts deduct stock; see `stock-deduction-source.md`.
