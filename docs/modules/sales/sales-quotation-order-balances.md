# Sales Quotation and Sales Order balances

An SO copied from an approved SQ stores the source quotation ID and an ordered list of source entry IDs in the SO header JSON. Existing SO records with only a quotation number are matched by item ID, item code, and UOM when each match is unique. Ambiguous matches stop the save so an allocation cannot be assigned to an arbitrary SQ line.

All active SOs linked to an SQ reserve their ordered quantities. An SO line must have a positive quantity within the remaining SQ balance. Editing a linked SO can reduce its original line quantity or remove a line, subject to posted delivery quantity. Adding lines, changing source items, switching quotations, and increasing an existing line quantity fail server validation. SQ edits must retain linked items and at least the quantities already ordered. The SO save uses a serializable transaction to prevent concurrent allocations from exceeding the SQ quantity.

Linked SO entry tables show the source SQ quantity, this SO quantity, delivered quantity, and the remaining SQ balance after all other active linked SOs and the current SO are counted. The SO totals summary also shows the aggregate remaining SQ quantity.

SQ and SO gross amounts are calculated from submitted line quantities and prices. Line discounts are applied before 12% VAT. VAT inclusive lines extract VAT from the discounted amount, and VAT exclusive lines add VAT to it. CWT uses the amount net of VAT. Submitted gross and VAT figures do not determine persisted totals.

SO discount changes require SO create permission while creating an order or SO update permission while editing one. Approved SO and SQ discounts are locked. Existing approval rules continue to determine which submitted documents enter approval. Posted Delivery Receipt lines provide delivered quantities on SO read responses. Order lines are locked after a Delivery Receipt posts; header-only edits preserve the original line IDs.

## Copying remaining lines downstream

Copy From uses the quantities on source lines after downstream allocations are counted. Removing a copied line before approval leaves that source line available for a later copy. SQ→SO reserves active SO quantities; SO→DR counts posted deliveries; DR→SI counts approved or posted invoices. The copied documents retain the source line reference. A later DR for the same SO receives its own number. Posting a DR checks the sum of its lines and earlier posted DR lines against each SO line, while posting an SI checks the sum of its lines and earlier approved or posted SIs against each DR line. Cancelled documents do not consume a source balance.
