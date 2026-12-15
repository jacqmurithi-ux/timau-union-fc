import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { verifyPaystackTransaction, verifyPaystackWebhookSignature } from "./paystack.ts";
import { clientIp, hashClientIp, verifyTurnstile } from "./abuse.ts";

const configuredOrigins = (Deno.env.get("SHOP_ALLOWED_ORIGINS") || "")
  .split(",").map((value) => value.trim()).filter(Boolean);
const allowedOrigins = new Set([
  "https://timauunionfc.co.ke",
  "https://www.timauunionfc.co.ke",
  "http://localhost:5500",
  "http://127.0.0.1:5500",
  ...configuredOrigins
]);
const corsHeaders = (origin: string | null) => ({
  ...(origin && allowedOrigins.has(origin) ? { "Access-Control-Allow-Origin": origin, "Vary": "Origin" } : {}),
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-paystack-signature, paystack-signature",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json"
});
const json = (body: unknown, status = 200, origin: string | null = null) =>
  new Response(JSON.stringify(body), { status, headers: corsHeaders(origin) });
Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") {
    if (origin && !allowedOrigins.has(origin)) return new Response("Origin not allowed", { status: 403 });
    return new Response("ok", { headers: corsHeaders(origin) });
  }
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, origin);
  if (origin && !allowedOrigins.has(origin)) return json({ error: "Origin not allowed" }, 403, origin);

  const url = Deno.env.get("SUPABASE_URL");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const paystack = Deno.env.get("PAYSTACK_SECRET_KEY");
  const paystackWebhookSecret = Deno.env.get("PAYSTACK_WEBHOOK_SECRET");
  if (!url || !service || !paystack) return json({ error: "Shop payment service is not configured" }, 503, origin);

  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const raw = new Uint8Array(await req.arrayBuffer());
  const suppliedSignature = req.headers.get("x-paystack-signature");
  const paystackSignature = req.headers.get("paystack-signature");

  async function verifyAndFinalize(reference: string, eventPayload?: unknown) {
    const { data: payment, error: paymentError } = await admin
      .from("shop_payments").select("id,order_id,amount_kes,status").eq("reference", reference).maybeSingle();
    if (paymentError) throw paymentError;
    if (!payment) throw new Error("Unknown payment reference");
    const verified = await verifyPaystackTransaction(reference, paystack!, Number(payment.amount_kes));
    const amountMinor = Number(verified.amount);
    const { data: finalized, error: finalizeError } = await admin.rpc("shop_finalize_payment", {
      _reference: reference,
      _amount_minor: amountMinor,
      _currency: verified.currency,
      _provider_payload: eventPayload ?? verified
    });
    if (finalizeError) throw finalizeError;
    // Creator earnings are written only after the existing Paystack finalizer
    // confirms a paid/fulfilled order. This RPC is idempotent, so webhook retries
    // can safely complete the ledger if an earlier attempt failed partway through.
    if (finalized?.status === "paid" || finalized?.status === "fulfilled") {
      const { error: earningsError } = await admin.rpc("marketplace_finalize_creator_earnings", {
        _reference: reference
      });
      if (earningsError) throw earningsError;
    }
    const { data: orderDates, error: datesError } = await admin
      .from("shop_orders")
      .select("estimated_ready_date,estimated_dispatch_date,estimated_delivery_from,estimated_delivery_to")
      .eq("id", payment.order_id).single();
    if (datesError) throw datesError;
    return { ...finalized, ...orderDates };
  }

  async function verifyAndFinalizeDonation(reference: string, eventPayload?: unknown) {
    const { data: donation, error } = await admin
      .from("club_donations").select("id,amount_kes,status").eq("reference", reference).maybeSingle();
    if (error) throw error;
    if (!donation) throw new Error("Unknown donation reference");
    const verified = await verifyPaystackTransaction(reference, paystack!, Number(donation.amount_kes));
    const { data: finalized, error: finalizeError } = await admin.rpc("club_donation_finalize_payment", {
      _reference: reference,
      _amount_minor: Number(verified.amount),
      _currency: verified.currency,
      _provider_payload: eventPayload ?? verified
    });
    if (finalizeError) throw finalizeError;
    return finalized;
  }

  if (suppliedSignature || paystackSignature) {
    if (!await verifyPaystackWebhookSignature(raw, {
      webhookSecret: paystackWebhookSecret,
      paystackSecret: paystack,
      paystackSignature,
      legacySignature: suppliedSignature
    })) return json({ error: "Invalid signature" }, 401, origin);
    let event: any;
    try { event = JSON.parse(new TextDecoder().decode(raw)); }
    catch { return json({ error: "Invalid event" }, 400, origin); }
    if (event.event !== "charge.success") return json({ received: true }, 200, origin);
    try {
      const reference = String(event.data?.reference || "");
      const result = event.data?.metadata?.type === "club_donation"
        ? await verifyAndFinalizeDonation(reference, event.data)
        : await verifyAndFinalize(reference, event.data);
      return json({ received: true, status: result.status }, 200, origin);
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Webhook processing failed" }, 400, origin);
    }
  }

  let body: any;
  try { body = JSON.parse(new TextDecoder().decode(raw)); }
  catch { return json({ error: "Invalid request" }, 400, origin); }

  async function verifiedAccountUser() {
    try {
      const authorization = req.headers.get("authorization") || "";
      const token = authorization.replace(/^Bearer\\s+/i, "");
      if (!token || token === Deno.env.get("SUPABASE_ANON_KEY") || token === Deno.env.get("SUPABASE_PUBLISHABLE_KEY")) return null;
      const publicKey = req.headers.get("apikey") || "";
      if (!publicKey) return null;
      const authClient = createClient(url!, publicKey, { auth: { persistSession: false, autoRefreshToken: false } });
      const { data, error } = await authClient.auth.getUser(token);
      if (error || !data.user || !data.user.email || !data.user.email_confirmed_at) return null;
      return { id: data.user.id, email: data.user.email.trim().toLowerCase() };
    } catch {
      // Auth lookup failure must never block guest checkout.
      return null;
    }
  }

  if (body.action === "account_orders") {
    try {
      const user = await verifiedAccountUser();
      if (!user) return json({ error: "Sign in with a verified email address to view your account." }, 401, origin);
      const { error: claimError } = await admin.from("shop_orders").update({ customer_id: user.id })
        .is("customer_id", null).eq("customer_email", user.email);
      if (claimError) throw claimError;
      const { data: orders, error: ordersError } = await admin.from("shop_orders")
        .select("id,order_number,amount_kes,status,fulfillment_status,fulfillment,created_at,paid_at,estimated_ready_date,estimated_dispatch_date,estimated_delivery_from,estimated_delivery_to")
        .eq("customer_id", user.id).order("created_at", { ascending: false }).limit(100);
      if (ordersError) throw ordersError;
      const ids = (orders || []).map((order: any) => order.id);
      if (!ids.length) return json({ orders: [] }, 200, origin);
      const [{ data: items, error: itemsError }, { data: payments, error: paymentsError }] = await Promise.all([
        admin.from("shop_order_items").select("order_id,product_name,quantity,unit_price_kes,line_total_kes,selected_size,selected_color").in("order_id", ids),
        admin.from("shop_payments").select("order_id,status").in("order_id", ids)
      ]);
      if (itemsError) throw itemsError;
      if (paymentsError) throw paymentsError;
      return json({ orders: (orders || []).map((order: any) => ({
        ...order,
        payment_status: (payments || []).find((p: any) => p.order_id === order.id)?.status || "unavailable",
        items: (items || []).filter((item: any) => item.order_id === order.id)
      })) }, 200, origin);
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Account history is temporarily unavailable" }, 400, origin);
    }
  }

  if (body.action === "bestsellers") {
    try {
      // Only aggregate verified LIVE Paystack payments. Never return order or customer data.
      const { data: payments, error: paymentError } = await admin
        .from("shop_payments").select("order_id")
        .eq("status", "success")
        .filter("provider_payload->>domain", "eq", "live");
      if (paymentError) throw paymentError;
      const paymentOrderIds = [...new Set((payments || []).map((p: any) => p.order_id).filter(Boolean))];
      if (!paymentOrderIds.length) return json({ product_ids: [] }, 200, origin);
      const { data: orders, error: orderError } = await admin
        .from("shop_orders").select("id").in("id", paymentOrderIds).in("status", ["paid", "fulfilled"]);
      if (orderError) throw orderError;
      const paidOrderIds = (orders || []).map((o: any) => o.id);
      if (!paidOrderIds.length) return json({ product_ids: [] }, 200, origin);
      const { data: items, error: itemsError } = await admin
        .from("shop_order_items").select("product_id,quantity").in("order_id", paidOrderIds);
      if (itemsError) throw itemsError;
      const totals = new Map<string, number>();
      for (const item of items || []) {
        if (item.product_id) totals.set(item.product_id, (totals.get(item.product_id) || 0) + Number(item.quantity || 0));
      }
      const product_ids = [...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([id]) => id);
      return json({ product_ids }, 200, origin);
    } catch {
      return json({ error: "Popular products are temporarily unavailable" }, 503, origin);
    }
  }

  if (body.action === "initialize") {
    let checkoutOrderId: string | null = null;
    let checkoutReference: string | null = null;
    try {
      const turnstileSecret = Deno.env.get("TURNSTILE_SECRET_KEY");
      const ip = clientIp(req);
      if (!turnstileSecret || !ip) return json({ error: "Secure checkout protection is not configured" }, 503, origin);
      const allowedHostnames = (Deno.env.get("TURNSTILE_ALLOWED_HOSTNAMES") || "timauunionfc.co.ke,www.timauunionfc.co.ke")
        .split(",").map((value) => value.trim()).filter(Boolean);
      const captchaValid = await verifyTurnstile(String(body.captcha_token || ""), turnstileSecret, ip, fetch, allowedHostnames);
      if (!captchaValid) return json({ error: "Please complete the security check and try again" }, 400, origin);
      const ipHash = await hashClientIp(ip, service);
      const { data: withinLimit, error: limitError } = await admin.rpc("shop_checkout_rate_limit", { _ip_hash: ipHash });
      if (limitError) throw limitError;
      if (withinLimit !== true) return json({ error: "Too many checkout attempts. Please wait ten minutes and try again." }, 429, origin);
      await admin.rpc("shop_expire_orders");
      const { data: created, error: createError } = await admin.rpc("shop_create_order", {
        _items: body.items,
        _customer_name: body.customer_name,
        _customer_email: body.customer_email,
        _customer_phone: body.customer_phone,
        _fulfillment: body.fulfillment,
        _delivery_details: body.delivery_details || ""
      });
      if (createError) throw createError;
      checkoutOrderId = String(created.order_id);
      // Referral attribution is accepted only when the order contains at least
      // one line item owned by the approved creator behind this active code.
      // Invalid or unrelated codes never block the customer's checkout.
      const referralCode = String(body.referral_code || "").trim();
      if (referralCode) {
        const { error: attributionError } = await admin.rpc("marketplace_attach_order_attribution", {
          _order_id: checkoutOrderId,
          _code: referralCode
        });
        if (attributionError) throw attributionError;
      }
      const accountUser = await verifiedAccountUser();
      if (accountUser && accountUser.email === String(body.customer_email || "").trim().toLowerCase()) {
        const { error: ownerError } = await admin.from("shop_orders").update({ customer_id: accountUser.id }).eq("id", checkoutOrderId);
        if (ownerError) throw ownerError;
      }

      const reference = "TUF_" + crypto.randomUUID().replaceAll("-", "");
      checkoutReference = reference;
      const { data: order, error: orderError } = await admin
        .from("shop_orders").select("id,order_number,amount_kes,customer_email").eq("id", created.order_id).single();
      if (orderError || !order) throw orderError || new Error("Order could not be loaded");

      const { error: paymentInsertError } = await admin.from("shop_payments").insert({
        order_id: order.id, reference, amount_kes: order.amount_kes, status: "initialized"
      });
      if (paymentInsertError) throw paymentInsertError;

      const callbackUrl = Deno.env.get("SHOP_CALLBACK_URL") || "https://timauunionfc.co.ke/shop.html?payment=return";
      const response = await fetch("https://api.paystack.co/transaction/initialize", {
        method: "POST",
        headers: { Authorization: "Bearer " + paystack, "Content-Type": "application/json" },
        body: JSON.stringify({
          email: order.customer_email,
          amount: Math.round(Number(order.amount_kes) * 100),
          currency: "KES",
          reference,
          metadata: { order_id: order.id, order_number: order.order_number },
          callback_url: callbackUrl
        })
      });
      const initialized = await response.json();
      if (!response.ok || !initialized.status || !initialized.data?.authorization_url) {
        await admin.from("shop_payments").update({ status: "failed", provider_payload: initialized }).eq("reference", reference);
        await admin.from("shop_orders").update({ status: "payment_failed" }).eq("id", order.id);
        throw new Error("Could not initialize Paystack payment");
      }
      await admin.from("shop_payments").update({
        provider_payload: { authorization_url: initialized.data.authorization_url }
      }).eq("reference", reference);
      return json({ authorization_url: initialized.data.authorization_url, reference, order_number: order.order_number }, 200, origin);
    } catch (error) {
      // Release the reservation promptly on any initialization failure. If Paystack
      // actually accepted a request but the response was lost, a later verified
      // success is held for manual review rather than silently consuming stock.
      if (checkoutReference) {
        await admin.from("shop_payments").update({ status: "failed" }).eq("reference", checkoutReference);
      }
      if (checkoutOrderId) {
        await admin.from("shop_orders").update({ status: "payment_failed" }).eq("id", checkoutOrderId).eq("status", "pending_payment");
      }
      return json({ error: error instanceof Error ? error.message : "Checkout could not be started" }, 400, origin);
    }
  }

  if (body.action === "impact_summary") {
    try {
      // Public aggregate only: successful LIVE shop payments attached to paid/fulfilled
      // orders, and verified successful club donations. No customer or donor data leaves here.
      const readAll = async (build: (from: number, to: number) => any) => {
        const rows: any[] = [];
        for (let offset = 0; ; offset += 1000) {
          const { data, error } = await build(offset, offset + 999);
          if (error) throw error;
          rows.push(...(data || []));
          if (!data || data.length < 1000) break;
        }
        return rows;
      };
      const payments = await readAll((from, to) => admin.from("shop_payments")
        .select("order_id,amount_kes,shop_orders!inner(status)")
        .eq("status", "success")
        .filter("provider_payload->>domain", "eq", "live")
        .in("shop_orders.status", ["paid", "fulfilled"])
        .range(from, to));
      const orderIds = [...new Set(payments.map((row: any) => row.order_id).filter(Boolean))];
      let unitsSold = 0;
      for (let start = 0; start < orderIds.length; start += 200) {
        const ids = orderIds.slice(start, start + 200);
        const items = await readAll((from, to) => admin.from("shop_order_items")
          .select("quantity").in("order_id", ids).range(from, to));
        unitsSold += items.reduce((sum: number, item: any) => sum + Number(item.quantity || 0), 0);
      }
      const merchandiseSalesKes = payments.reduce((sum: number, payment: any) => sum + Number(payment.amount_kes || 0), 0);
      const donations = await readAll((from, to) => admin.from("club_donations")
        .select("amount_kes").eq("status", "success").not("verified_at", "is", null)
        .filter("provider_payload->>domain", "eq", "live").range(from, to));
      const supportReceivedKes = donations.reduce((sum: number, donation: any) => sum + Number(donation.amount_kes || 0), 0);
      return json({
        units_sold: unitsSold,
        merchandise_sales_kes: Number(merchandiseSalesKes.toFixed(2)),
        support_received_kes: Number(supportReceivedKes.toFixed(2))
      }, 200, origin);
    } catch {
      return json({ error: "Cumulative shop totals are temporarily unavailable" }, 503, origin);
    }
  }

  if (body.action === "recent_donations") {
    try {
      // Public response is intentionally limited to the five latest verified donations.
      // Never return email, phone, payment reference, or internal donor details.
      const { data, error } = await admin.from("club_donations")
        .select("donor_name,is_anonymous,amount_kes,verified_at")
        .eq("status", "success")
        .not("verified_at", "is", null)
        .order("verified_at", { ascending: false })
        .limit(5);
      if (error) throw error;
      return json({
        donations: (data || []).map((row: any) => ({
          display_name: row.is_anonymous ? "Anonymous supporter" : row.donor_name,
          amount_kes: Number(row.amount_kes),
          donated_at: row.verified_at
        }))
      }, 200, origin);
    } catch {
      return json({ error: "Recent contributions are temporarily unavailable" }, 503, origin);
    }
  }

  if (body.action === "donate_initialize") {
    let donationReference: string | null = null;
    try {
      const turnstileSecret = Deno.env.get("TURNSTILE_SECRET_KEY");
      const ip = clientIp(req);
      if (!turnstileSecret || !ip) return json({ error: "Secure contribution protection is not configured" }, 503, origin);
      const allowedHostnames = (Deno.env.get("TURNSTILE_ALLOWED_HOSTNAMES") || "timauunionfc.co.ke,www.timauunionfc.co.ke")
        .split(",").map((value) => value.trim()).filter(Boolean);
      const captchaValid = await verifyTurnstile(String(body.captcha_token || ""), turnstileSecret, ip, fetch, allowedHostnames, "donate");
      if (!captchaValid) return json({ error: "Please complete the security check and try again" }, 400, origin);
      const ipHash = await hashClientIp(ip, service);
      const { data: withinLimit, error: limitError } = await admin.rpc("shop_checkout_rate_limit", { _ip_hash: ipHash });
      if (limitError) throw limitError;
      if (withinLimit !== true) return json({ error: "Too many attempts. Please wait ten minutes and try again." }, 429, origin);

      const isAnonymous = body.is_anonymous === true;
      const submittedName = String(body.donor_name || "").trim();
      const name = submittedName;
      const email = String(body.donor_email || "").trim().toLowerCase();
      const phone = String(body.donor_phone || "").trim();
      const amount = Number(body.amount_kes);
      if ((name.length < 2 || name.length > 160) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || phone.length < 7 || phone.length > 32) {
        return json({ error: "Enter a valid name (unless donating anonymously), email address and phone number" }, 400, origin);
      }
      if (!Number.isSafeInteger(amount) || amount < 1 || amount > 9999999999) {
        return json({ error: "Enter a whole-number contribution of at least KSh 1" }, 400, origin);
      }
      const reference = "TUF_DON_" + crypto.randomUUID().replaceAll("-", "");
      donationReference = reference;
      const { error: insertError } = await admin.from("club_donations").insert({
        donor_name: name, is_anonymous: isAnonymous, donor_email: email, donor_phone: phone,
        amount_kes: amount, reference, status: "initialized"
      });
      if (insertError) throw insertError;

      const callbackUrl = (origin && allowedOrigins.has(origin) ? origin : "https://timauunionfc.co.ke") + "/shop.html?donation=return";
      const response = await fetch("https://api.paystack.co/transaction/initialize", {
        method: "POST",
        headers: { Authorization: "Bearer " + paystack, "Content-Type": "application/json" },
        body: JSON.stringify({
          email, amount: Math.round(amount * 100), currency: "KES", reference,
          metadata: { type: "club_donation", is_anonymous: isAnonymous },
          callback_url: callbackUrl
        })
      });
      const initialized = await response.json();
      if (!response.ok || !initialized.status || !initialized.data?.authorization_url) {
        await admin.from("club_donations").update({ status: "failed", provider_payload: initialized }).eq("reference", reference);
        throw new Error("Could not initialize Paystack contribution");
      }
      await admin.from("club_donations").update({
        provider_payload: { authorization_url: initialized.data.authorization_url }
      }).eq("reference", reference);
      return json({ authorization_url: initialized.data.authorization_url, reference }, 200, origin);
    } catch (error) {
      if (donationReference) await admin.from("club_donations").update({ status: "failed" }).eq("reference", donationReference).eq("status", "initialized");
      return json({ error: error instanceof Error ? error.message : "Contribution could not be started" }, 400, origin);
    }
  }

  if (body.action === "donate_verify") {
    try {
      const result = await verifyAndFinalizeDonation(String(body.reference || ""));
      return json({ verified: result.status === "success", status: result.status }, 200, origin);
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Contribution verification failed" }, 402, origin);
    }
  }

  if (body.action === "verify") {
    try {
      const result = await verifyAndFinalize(String(body.reference || ""));
      return json({ verified: result.status === "paid", status: result.status, order_number: result.order_number }, 200, origin);
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Payment verification failed" }, 402, origin);
    }
  }
  return json({ error: "Unknown action" }, 400, origin);
});
