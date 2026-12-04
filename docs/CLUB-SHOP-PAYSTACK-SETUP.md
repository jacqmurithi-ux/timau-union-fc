# Club Shop Paystack checkout — deployment prerequisites

PR #133 is intentionally a draft. The migration and checkout code are not active in production.

## Checkout abuse protection

The checkout now fails closed unless Cloudflare Turnstile is configured and verified server-side.

1. Create a Turnstile widget in Cloudflare for `timauunionfc.co.ke` and `www.timauunionfc.co.ke`.
2. Copy its public site key into `shop.html`, replacing `REPLACE_WITH_CLOUDFLARE_TURNSTILE_SITE_KEY`.
3. Add the Turnstile secret to Supabase Edge Function secrets as `TURNSTILE_SECRET_KEY`. Do not put the secret in GitHub Pages or browser code.
4. The Edge Function verifies the token against Cloudflare, checks the hostname and `checkout` action, and applies a server-side per-IP limit of 12 attempts per ten-minute window. Only a keyed SHA-256 digest of the IP is stored.

Until the public site key and server secret are configured, the checkout button remains disabled. This is intentional; there is no bypass or test-only production fallback.

## Isolated test project configuration

For a non-production Supabase project, configure these Edge Function secrets independently; never copy production secrets:

- `PAYSTACK_SECRET_KEY` — Paystack test-mode API secret.
- `PAYSTACK_WEBHOOK_SECRET` — the matching test-mode webhook signing secret.
- `TURNSTILE_SECRET_KEY` — a separate Turnstile secret for the test widget.
- `TURNSTILE_ALLOWED_HOSTNAMES` — comma-separated exact hostnames for the test widget, for example `localhost,127.0.0.1` when serving the isolated test site locally.
- `SHOP_ALLOWED_ORIGINS` — comma-separated test browser origins, for example `http://localhost:5500`.
- `SHOP_CALLBACK_URL` — the matching test checkout return URL, for example `http://localhost:5500/shop.html?payment=return`.

The function keeps the production domains in its allowlist; additional origins and Turnstile hostnames are supplied only through the isolated project's environment. The test widget must explicitly allow the selected hostname.

For local browser testing, set `window.TIMAU_SUPABASE_CONFIG` before the shop page's module script runs:

```html
<script>
  window.TIMAU_SUPABASE_CONFIG = {
    url: "https://YOUR-TEST-PROJECT.supabase.co",
    anonKey: "YOUR-TEST-PROJECT-PUBLISHABLE-KEY"
  };
</script>
```

Use the test project's publishable key only. Do not add service-role or payment secrets to this configuration. Make this change only in a local test copy, not the production site files. The shop and manager modules fall back to the production project configuration when no override is supplied.

## Reservation expiry

The migration schedules `shop_expire_orders()` every minute when `pg_cron` is available. Confirm the job exists in Supabase Cron after an approved migration. The order RPC also expires stale reservations during checkout, so availability calculations do not depend on the cron job.

## Required secrets

- `PAYSTACK_SECRET_KEY` — Paystack API secret, server-side only.
- `PAYSTACK_WEBHOOK_SECRET` — Paystack webhook signing secret, server-side only.
- `TURNSTILE_SECRET_KEY` — Cloudflare Turnstile secret, server-side only.

No real credentials are stored in this repository. CI uses mocked Paystack and Turnstile responses.

## Authorization contract

The database policy helper remains private. The manager page uses `public.shop_manager_access()`, a `SECURITY INVOKER` RPC that returns only the signed-in caller's manager capability by calling `private.shop_can_manage()`. It is executable by authenticated users only; it is not a public `SECURITY DEFINER` authorization bypass. The private helper recognizes active Platform Admin capability or an active Chairman club role.

## Production boundary

Before activating this feature: review the exact migration diff, approve the migration separately, configure the secrets and public site key, run Supabase security/performance advisors after migration, test Paystack in test mode, and obtain separate approval before merge or GitHub Pages publication.
