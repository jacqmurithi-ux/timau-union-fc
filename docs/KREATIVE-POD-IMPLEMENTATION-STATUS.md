# KREATIVE POD implementation status

Development branch: `feat/kreative-pod-marketplace`
Draft pull request: #161
Production target: Timau Union FC Supabase project `owvvimydkjsjlrmnzvdi`.

## Implemented in this development branch

### Creator discovery and storefronts
- Public approved-creator directory at `/creators.html`, linked from the existing club shop catalogue.
- Public creator storefront at `/creator.html?slug=<store-slug>`.
- Store pages show approved creator products that are published and have aggregate stock above zero.
- Product-specific links include the creator referral code; the existing shop checkout reads `?ref=CODE`.

### Creator Studio
- `/creator-studio.html` uses the existing Supabase Auth login.
- Pending-only creator application and approved-creator workspace.
- Creator product create/edit forms and JPG/PNG/WebP media upload to the existing `shop-product-images` bucket, under a creator-specific folder.
- Product edits preserve existing photo URLs.
- New creator products are forced to draft/zero stock. A database guard prevents creators from changing publish state or stock; shop managers retain control.
- Creator referral code display, earnings ledger summary, and payout request form.

### Creator sales and earnings
- Existing club shop checkout accepts a referral code and sends it to the trusted Edge Function.
- Server-side attribution only succeeds if the order contains at least one product owned by the referred approved creator.
- Approved creators receive a generated referral code.
- Creator share rate is an explicit administrator-configured setting; no percentage is assumed.
- Order-item creator ownership and share-rate snapshots preserve the sale's original commercial terms.
- Creator earnings are recorded only after existing Paystack verification and `shop_finalize_payment` return a paid/fulfilled order.
- A unique ledger row per order item and conflict-safe insert protect against duplicate webhook delivery.

### Payout operations
- Creator payout requests are limited to approved creators and available unallocated earnings.
- Administrator/Chairman review and approval/rejection RPCs.
- Payout allocations support partial payout reconciliation without allocating the same earnings twice.
- Paid settlement requires a recorded bank/M-Pesa reference and records payout events.
- `/creator-payout-admin.html` provides the review and settlement UI.

### Security additions
- Creator media upload/update/delete is restricted to the creator's own storage folder.
- Creator product database guard prevents self-publication and self-allocation of inventory.
- Existing Paystack verifier, shop finalizer, stock reservation path, and club donations were not replaced.

## Variant-level inventory — NOT RESOLVED
Production inspection and draft PR #146 confirm that size/colour choices are stored on order lines but stock reservation and deduction still use aggregate product stock. The existing production database has the size/colour options migration, but does not yet have a per-combination inventory table. This requires a dedicated additive migration and replacement of checkout/finalization routines with variant-aware reservation, late-payment handling and exactly-once stock movements. No partial variant migration has been applied.

## Release blockers / evidence not yet available
- No disposable PostgreSQL clone or Supabase development database branch is currently available. The Supabase project currently reports only its main branch. No branch has been created because its compute cost has not been quoted/approved.
- Neither marketplace migration nor the new creator media/product/payout migrations has been executed against PostgreSQL.
- No SQL parser/integration run, RLS role matrix, or rollback rehearsal has been completed.
- Paystack test-mode success, failure, expiry, late payment, and duplicate webhook scenarios have not been executed.
- Existing variant inventory defects remain unresolved; draft PRs #145/#146 document the production findings.
- The static CI workflow exists, but a workflow run for the latest branch head has not been returned/verified.
- Creator earnings dashboard and payout screens are committed but not browser-tested.
- Founding Timau Union FC creator enrollment still requires selecting and verifying the authorised existing Auth user. No Auth user was guessed or seeded.
- Share rate must be agreed and configured by an authorised administrator before creator products can be sold.

## Required next sequence
1. Provision/approve a disposable Supabase development branch or disposable PostgreSQL clone.
2. Correct and apply the five marketplace migrations there; inspect SQL errors and advisors.
3. Implement per-variant inventory and migrate the existing shop checkout/finalizer without changing production.
4. Run RLS role matrix, creator media access, product guard, payout concurrency, and ledger reconciliation tests.
5. Run Paystack test-mode successful, failed, expired, late-payment, and duplicate-webhook journeys; verify stock and earnings exactly once.
6. Run browser E2E for directory, storefront, product links, creator CRUD, media upload, earnings, payout requests and admin reconciliation.
7. Rehearse rollback on the disposable environment and reconcile pre/post data snapshots.
8. Generate final SHA-256 release manifest from exact validated migration bytes and attach test evidence.
9. Only then request approval to merge/deploy. Do not switch public links or retire the existing shop until the consolidated marketplace is accepted.

## Production protection
No production SQL or migrations executed; no live deployment; no Paystack secret/configuration changes; no live products, orders, payments, stock, customer accounts, donations or Auth records modified; no old shop retirement. PR #161 remains draft.
