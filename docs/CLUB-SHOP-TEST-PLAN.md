# Club shop implementation and test plan

## Scope and invariants
- Catalogue starts empty; no sample merchandise, prices, images or stock are seeded.
- Only active products with positive physical stock appear in the public catalogue.
- Admin and Chairman access is checked against the union of active club roles.
- Customer input contains product IDs and quantities only. The database calculates prices and totals.
- A checkout creates a 20-minute stock reservation; it does not decrement physical stock.
- Expired reservations stop counting toward available stock. The expiry RPC marks stale orders expired when checkout is next initialized.
- Successful payment converts the reservation into a stock deduction inside one transaction.
- A late verified payment with insufficient stock is recorded as payment_review and must be handled by club staff.
- Paystack verification and signed webhooks use the same idempotent database finalization RPC.
- Direct anon/authenticated execution of order creation, expiry and payment-finalization RPCs is revoked; only service_role can execute them.
- Paystack secret is held only by the Edge Function.

## Required configuration
1. Review and explicitly approve the SQL migration before applying it to any hosted database.
2. Deploy the `club-shop` Edge Function with JWT verification disabled at the gateway because Paystack webhooks have no Supabase JWT. The function validates webhook HMAC signatures itself.
3. Set Edge Function secret `PAYSTACK_SECRET_KEY` to the Paystack API secret. Also set `PAYSTACK_WEBHOOK_SECRET` to the separate test-mode webhook signing secret (`whsec_...`) from Paystack Developers > API configuration. Keep both server-side; never use a live-mode secret for test-mode webhooks.
4. Configure Paystack webhook URL to `https://owvvimydkjsjlrmnzvdi.supabase.co/functions/v1/club-shop`.
5. Confirm the merchant account supports KES before enabling payments; do not assume M-Pesa or any other channel is enabled.
6. Confirm pickup and delivery operating details before production activation.

## Database tests (ephemeral PostgreSQL CI; no Supabase branch required)
- GitHub Actions starts a disposable PostgreSQL 16 service, creates minimal Supabase auth/role fixtures, and applies the actual shop migration from this branch.
- Migration applies cleanly and all four shop tables have RLS enabled.
- Anon/authenticated cannot execute `shop_create_order`, `shop_expire_orders` or `shop_finalize_payment`; service_role can.
- Manager access returns true for Admin-only, Chairman-only and multi-role Admin/Chairman users; false for other roles and unauthenticated users.
- Product insert/update/delete is denied to non-managers and allowed to Admin/Chairman.
- Duplicate product IDs, malformed email, invalid quantities, inactive products and insufficient stock are rejected.
- Multiple concurrent checkouts cannot reserve more units than physical stock.
- Stock quantity remains unchanged while an order is pending.
- Expired reservations become available again without reducing physical stock.
- A manager cannot reduce physical stock below active reservations.
- Payment finalization deducts stock once; repeated finalization is idempotent.
- Late payment with adequate remaining stock is safely finalized; late payment with insufficient stock enters payment_review without a stock deduction.

## Paystack verification and webhook contract tests
- The disposable CI job runs mocked Paystack tests covering current `Paystack-Signature` timestamped HMAC (`t.rawBody`), 300-second replay window, multiple `v1` signatures during key rotation, malformed/tampered signatures, legacy `X-Paystack-Signature` compatibility, no downgrade when the modern header is invalid, successful KES callback verification, server-side bearer authorization, encoded references, pending/failed states, provider/reference/amount/currency mismatches and HTTP errors.
- These tests use CI-only fake secrets and mocked provider responses; they do not contact Paystack or prove merchant account/test-key configuration. The modern webhook signing secret is separate from the API secret.

## Edge Function and checkout tests (Paystack test credentials only)
- Empty catalogue and zero-stock/inactive product filtering.
- Client-supplied price or total is ignored.
- Invalid/missing customer and delivery details are rejected.
- Paystack initialization failure marks the payment/order failed and releases the reservation.
- Pending, failed, wrong-currency, wrong-amount, unknown-reference and mismatched-reference responses never mark an order paid.
- Valid verification and valid signed webhook both call the same finalizer.
- Run an end-to-end test-mode payment using the merchant's Paystack test secret and confirm the provider callback and webhook each reach the same finalizer.
- Invalid webhook signatures are rejected; duplicate webhook delivery is idempotent.
- A payment_review response is never presented to the customer as a confirmed paid order.
- Test pickup/delivery, callback refresh, mobile layout and abandoned-checkout expiry.

## Review gates
- No production migration, Edge Function deployment, secret configuration, merge or GitHub Pages publication without separate approval.
- No live payment tests until Paystack KES capability and merchant configuration are confirmed.
- Keep the PR in draft until all isolated database, role, checkout and webhook tests pass.
