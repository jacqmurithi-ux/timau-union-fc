# KREATIVE POD implementation status

Development branch: `feat/kreative-pod-marketplace`

Production target: Timau Union FC Supabase project `owvvimydkjsjlrmnzvdi`.

## Work committed
- Additive marketplace schema foundation for creator profiles, referral codes, creator earnings ledger, payouts and moderated product reviews.
- Optional creator ownership on existing products and referral attribution fields on existing orders.
- Creator approval guard; self-registration always enters pending status.
- RLS policies for public approved creator profiles, owner-scoped creator data and existing club managers.
- Service-role-only attribution RPC; browser clients cannot assign an arbitrary creator to an order.
- Static migration safety test.

## Not implemented / release blockers
- The checkout Edge Function does not yet call the attribution RPC after creating an order. Attribution is therefore schema-ready, not end-to-end.
- Creator earnings ledger population and payout lifecycle RPCs are not implemented.
- Creator product CRUD/media upload and creator dashboard are not implemented.
- Founding Timau Union FC creator enrollment requires an explicitly selected, verified existing Auth user; no account was guessed or seeded.
- Existing shop variant inventory defects documented in draft PRs #145/#146 remain unresolved.
- No disposable PostgreSQL instance, Supabase CLI or local Postgres integration environment was available in this run. SQL has not been executed or integration-tested.
- No production migration, deployment, Paystack change, existing-shop data change or old-shop retirement has occurred.

## Required verification before production
1. Apply migration to a disposable clone of production schema.
2. Run SQL/RLS tests as anon, customer, creator, shop manager and platform administrator.
3. Fix variant-level reservation, deduction, refund/expiry and stock-ledger double-write behavior.
4. Update trusted checkout to capture referral code, attach it server-side, and create immutable creator ledger entries only after verified payment; webhook replay must be idempotent.
5. Implement and test creator storefront, catalogue CRUD, media storage, order reporting and payout approval.
6. Reconcile founding club products, customers, orders, payments and donation records without changing original IDs or references.
7. Run browser E2E, webhook replay, concurrency and rollback tests.
8. Generate SHA-256 from the exact final migration bytes, release manifest and test evidence.
9. Deploy additive schema and marketplace behind a feature flag; switch public links only after acceptance.

## Safety
The migration is deliberately not applied. Treat this branch as development-only. Do not merge, deploy, or execute the migration until the blockers above are closed.
