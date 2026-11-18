# Copy From remaining balances

When an item is removed from a copied document, that line does not consume the source. A later copy presents the remaining source lines. Active SOs reserve SQ lines; posted DRs consume SO lines; approved or posted SIs consume DR lines. SQ→SO retains source quotation entry IDs; SO→DR retains source order entry IDs; DR→SI retains source receipt line IDs. Legacy SI lines without a receipt line ID are matched by receipt number, item code, and UOM only when that identifies one line.

A Sales Order can have multiple Delivery Receipts. The first DR may use the linked SO number; later DRs use an available DR sequence number. DR posting locks the linked SO and checks all posted DR quantities for each SO line. SI approval or posting locks referenced DRs and checks all approved or posted SI quantities for each DR line. Cancelled receipts and invoices do not consume a source balance.

CR Copy From uses the unpaid Sales Invoice amount. It subtracts gross collections in posted CR detail lines whose reference number matches that SI. Fully collected invoices are removed from the candidate list. CR posting locks the invoice and rejects a collection above its remaining amount. Other CR copy sources retain their existing behavior.

## FIFO source priority

Within the same branch and customer, Copy From offers the earliest approved or posted source with a remaining balance. SQ→SO uses SQ approval time, SO→DR uses SO approval time, DR→SI uses DR posting time, and SI→CR uses SI approval time. A newer source cannot be approved or posted downstream while an older source still has unprocessed quantity or an unpaid amount. Equal timestamps use the source ID as the tie breaker. The FIFO checks also run on the server when a downstream document is approved or posted, including direct workflow links. Earlier approvals from before this feature use their previous last status update as the ordering timestamp; new approvals store the exact time.
