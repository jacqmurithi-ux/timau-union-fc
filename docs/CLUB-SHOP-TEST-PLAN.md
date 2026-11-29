# Club shop implementation and test plan

## Scope
- Empty catalogue by default; no seeded merchandise or prices.
- Public catalogue displays active products with available stock only.
- Admin and Chairman roles manage products and approved prices.
- Customer checkout submits product IDs and quantities only; server reads current prices and validates stock.
- Paystack secret remains an Edge Function secret. Orders become paid only after verified Paystack transaction or signed webhook.

## Required deployment configuration
1. Review and explicitly approve the SQL migration before applying it to production.
2. Deploy the `club-shop` Edge Function.
3. Set Edge Function secret `PAYSTACK_SECRET_KEY`; Supabase URL, anon key and service role key are supplied by the Edge Function runtime.
4. Configure Paystack webhook URL to `https://owvvimydkjsjlrmnzvdi.supabase.co/functions/v1/club-shop`.
5. Confirm merchant account supports KES before enabling live payments; no payment channel is assumed.
6. Configure production redirect URL `https://timauunionfc.co.ke/shop.html` in the Paystack account.

## Functional checks
- Empty catalogue shows an empty state.
- Unauthenticated users cannot open manager operations.
- Only active Admin and Chairman roles can create/edit/publish products.
- A product with zero stock or inactive status is not listed.
- Invalid price, quantity, customer details and delivery details are rejected.
- Tampered client price/total is ignored; backend uses database price.
- Stock is checked and decremented transactionally at order creation.
- Successful Paystack verification with matching KES amount marks order paid.
- Failed, pending, wrong-currency, wrong-amount and unknown references never mark order paid.
- Duplicate webhook delivery is idempotent.
- Direct client writes to order/payment tables are denied.
- Test pickup and delivery flows, mobile layout and callback refresh.

## Known review gates
- Do not apply migration, deploy Edge Function, configure secrets, merge or publish until separately approved.
- Confirm exact pickup/delivery operating details and Paystack KES capability before production activation.
