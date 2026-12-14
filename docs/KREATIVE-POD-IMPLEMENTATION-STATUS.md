# KREATIVE POD implementation status

Development branch: `feat/kreative-pod-marketplace`
Draft pull request: #161
Production target: Timau Union FC Supabase project `owvvimydkjsjlrmnzvdi`.

## Customer-to-creator sales path committed
- Checkout page reads a referral code from `?ref=CODE` and sends it to the existing shop Edge Function.
- The existing Edge Function attaches attribution server-side only when the order contains at least one product owned by that approved creator.
- Creator share rate is an explicit admin-configured setting; no commercial split has been assumed. It must be configured before creator-owned products can be checked out.
- On creator approval, a unique referral code is generated automatically.
- Order-line creator ownership and share rate are snapshotted at order creation, so later product edits cannot rewrite the historical creator.
- After the existing Paystack verifier and `shop_finalize_payment` confirm a paid/fulfilled order, the Edge Function calls a service-role-only earnings finalizer.
- Earnings are unique per order item; duplicate webhook delivery cannot insert a second ledger row.
- If creator ledger finalization fails after payment, the webhook returns an error so Paystack can retry; the already-finalized shop order remains idempotent.

## Existing shop protection
- Uses the existing Paystack initialization, transaction verification, webhook signature verification, stock reservation and `shop_finalize_payment` flow.
- No separate marketplace payment gateway or checkout finalizer has been introduced.
- No production database migration, Paystack secret change, live order/product/stock mutation, deployment or old-shop retirement has occurred.

## Remaining implementation / release blockers
- Creator dashboard and public creator storefront pages are not yet implemented.
- Creator product creation/editing/media upload and referral-link sharing UI are not yet implemented; the current checkout can consume a supplied `?ref=CODE` link.
- Creator earnings views, payout requests, administrator payout approval and payout reconciliation are not implemented.
- Founding Timau Union FC creator enrollment requires selecting the authorised existing Auth user; no account has been guessed or seeded.
- Existing shop variant inventory defects documented in draft PRs #145/#146 remain unresolved.
- No disposable PostgreSQL instance, Supabase CLI or local Postgres integration environment was available in this run. SQL has not been executed or integration-tested.
- Paystack test-mode customer checkout, webhook replay, concurrency and browser E2E have not been run.
- GitHub Actions static checks passed on the creator earnings migration and checkout/referral test commits.

## Required verification before production
1. Run both migrations against a disposable clone of the current production schema.
2. Test RLS and creator approval as anon, customer, creator, shop manager and platform administrator.
3. Test configured creator share rate, pending/unapproved creators, invalid codes and cross-creator mixed baskets.
4. Run a Paystack test-mode checkout end-to-end; verify referral attribution, paid order, stock deduction and one ledger row per creator-owned order item.
5. Replay the same webhook and confirm no duplicate stock deduction or creator earnings.
6. Test delayed payment, expired reservation, failed/cancelled order and manual-review cases.
7. Resolve the existing size/colour variant reservation, deduction and reconciliation defects.
8. Implement creator storefront/product/media operations, earnings dashboard and payout workflow.
9. Reconcile founding club products, customers, orders, payments and donation records without changing original IDs or references.
10. Run browser E2E, concurrency, rollback and release-manifest verification.
11. Deploy additive schema and marketplace behind a feature flag; switch public links only after acceptance.

## Safety
PR #161 remains a draft. Treat this branch as development-only. Do not merge, deploy, or execute either migration in production until all blockers are closed and full verification evidence is attached.
