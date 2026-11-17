# Cash Advance Type Maintenance

`CATM` is the Cash Advance Type Maintenance module. Its permission controls the maintenance page and writes; Cash Advance users may read the type catalog to select a type for a request. The company-wide type catalog stores a unique, immutable `code` separately from `name`.

New codes use the Transaction Number Setup sequence for `CATM`. The default is automatic `CATM` plus six digits, starting at 1. Administrators can change the format or use manual input. The sequence must cover all branches because types belong to the company, not a branch. Existing records are assigned codes in creation order by the database migration; the numbering helper skips already issued codes.

Company provisioning and the maintenance seed add the fifteen standard types in the requested order. The seed uses the standard `CATM` code format and skips codes already assigned to the company; later interactive creation uses the configured sequence and skips issued codes. Existing names match case-insensitively. The seed does not change an existing type's status or settings. Seeded types are active with optional limit, term, due basis, and payment method unset, so the Cash Advance module settings supply applicable defaults. The maintenance seed is rerunnable after Core module seeding.
