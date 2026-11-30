---
name: accidental-data-loss-prevention
description: Block data-loss and money-loss mistakes in CulinaryOS work before the tool runs. Covers tenant isolation, integer-cents payments, idempotency, offline containment, and secret hygiene.
---

# Accidental data loss prevention

Apply this checklist before any write, migration, payment change, or env edit. It encodes the mandatory baseline in `SECURITY.md`. A failed check stops the operation; fix and re-check.

## Tenant isolation

- Every tenant-scoped query runs with Row Level Security enforced (`app.tenant_id` or `auth.uid()`). No client-supplied parameter may bypass RLS.
- The `service_role` key stays inside `apps/server`. It never appears in client code or any `VITE_*` variable.
- Cross-tenant reads or writes are a critical failure. Verify the tenant context first on shared-vendor or reporting queries.

## Money handling

- All currency is integer cents (`$10.50` = `1050`). Float math on money fails the build.
- Every payment modification carries an immutable `idempotency_key`. No key, no charge.
- PANs, CVVs, and stripe data are never stored, logged, or transmitted by our code. Card-present goes through the Stripe Terminal SDK; online checkout uses Stripe Elements iframes only.

## Offline containment

- An unacknowledged offline card transaction is never treated as paid until the server cryptographically acknowledges it after reconnect.
- Cash settlements and manager comps in offline mode require explicit manager PIN validation.

## Access and secrets

- Admin, back-office, and reporting screens stay behind session checks plus 4-digit manager/owner PIN. Cashier/server roles never reach management or financial endpoints, even by typed URL.
- Never commit credentials, API tokens, or `.env` files. Report vulnerabilities privately to the owner; never disclose before a patch ships.
