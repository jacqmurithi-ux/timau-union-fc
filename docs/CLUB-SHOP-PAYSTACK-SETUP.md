# Club Shop Paystack checkout — deployment prerequisites

PR #133 is intentionally a draft. The migration and checkout code are not active in production.

## Checkout abuse protection

The checkout now fails closed unless Cloudflare Turnstile is configured and verified server-side.

1. Create a Turnstile widget in Cloudflare for `timauunionfc.co.ke` and `www.timauunionfc.co.ke`.
2. Copy its public site key into `shop.html`, replacing `REPLACE_WITH_CLOUDFLARE_TURNSTILE_SITE_KEY`.
3. Add the Turnstile secret to Supabase Edge Function secrets as `TURNSTILE_SECRET_KEY`. Do not put the secret in GitHub Pages or browser code.
4. The Edge Function verifies the token against Cloudflare, checks the hostname and `checkout` action, and applies a server-side per-IP limit of 12 attempts per ten-minute window. Only a keyed SHA-256 digest of the IP is stored.

Until the public site key and server secret are configured, the checkout button remains disabled. This is intentional; there is no bypass or test-only production fallback.

## Reservation expiry

The migration schedules `shop_expire_orders()` every minute when `pg_cron` is available. Confirm the job exists in Supabase Cron after an approved migration. The order RPC also expires stale reservations during checkout, so availability calculations do not depend on the cron job.

## Required secrets

- `PAYSTACK_SECRET_KEY` — Paystack API secret, server-side only.
- `PAYSTACK_WEBHOOK_SECRET` — Paystack webhook signing secret, server-side only.
- `TURNSTILE_SECRET_KEY` — Cloudflare Turnstile secret, server-side only.

No real credentials are stored in this repository. CI uses mocked Paystack and Turnstile responses.

## Production boundary

Before activating this feature: review the exact migration diff, approve the migration separately, configure the secrets and public site key, run Supabase security/performance advisors after migration, test Paystack in test mode, and obtain separate approval before merge or GitHub Pages publication.
