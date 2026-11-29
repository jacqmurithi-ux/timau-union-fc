import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const allowedOrigins = new Set([
  "https://timauunionfc.co.ke",
  "https://www.timauunionfc.co.ke",
  "http://localhost:5500",
  "http://127.0.0.1:5500"
]);
const corsHeaders = (origin: string | null) => ({
  ...(origin && allowedOrigins.has(origin) ? { "Access-Control-Allow-Origin": origin, "Vary": "Origin" } : {}),
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-paystack-signature",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json"
});
const json = (body: unknown, status = 200, origin: string | null = null) =>
  new Response(JSON.stringify(body), { status, headers: corsHeaders(origin) });
const hex = (bytes: ArrayBuffer) =>
  [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
const hmac = async (secret: string, body: Uint8Array) => hex(await crypto.subtle.sign(
  "HMAC",
  await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-512" }, false, ["sign"]),
  body
));
const safeEqual = (a: string, b: string) => {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return mismatch === 0;
};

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
  if (!url || !service || !paystack) return json({ error: "Shop payment service is not configured" }, 503, origin);

  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const raw = new Uint8Array(await req.arrayBuffer());
  const suppliedSignature = req.headers.get("x-paystack-signature");

  async function verifyAndFinalize(reference: string, eventPayload?: unknown) {
    if (!/^[A-Za-z0-9_-]{8,100}$/.test(reference)) throw new Error("Invalid payment reference");
    const response = await fetch("https://api.paystack.co/transaction/verify/" + encodeURIComponent(reference), {
      headers: { Authorization: "Bearer " + paystack }
    });
    const verified = await response.json();
    if (!response.ok || !verified.status || verified.data?.status !== "success" || verified.data?.reference !== reference) {
      throw new Error("Paystack has not confirmed this payment");
    }
    const { data: payment, error: paymentError } = await admin
      .from("shop_payments").select("id,amount_kes,status").eq("reference", reference).maybeSingle();
    if (paymentError) throw paymentError;
    if (!payment) throw new Error("Unknown payment reference");
    const amountMinor = Number(verified.data.amount);
    if (!Number.isSafeInteger(amountMinor) || amountMinor !== Math.round(Number(payment.amount_kes) * 100) || verified.data.currency !== "KES") {
      throw new Error("Payment amount or currency mismatch");
    }
    const { data: finalized, error: finalizeError } = await admin.rpc("shop_finalize_payment", {
      _reference: reference,
      _amount_minor: amountMinor,
      _currency: verified.data.currency,
      _provider_payload: eventPayload ?? verified.data
    });
    if (finalizeError) throw finalizeError;
    return finalized;
  }

  if (suppliedSignature) {
    const expected = await hmac(paystack, raw);
    if (!safeEqual(expected, suppliedSignature.toLowerCase())) return json({ error: "Invalid signature" }, 401, origin);
    let event: any;
    try { event = JSON.parse(new TextDecoder().decode(raw)); }
    catch { return json({ error: "Invalid event" }, 400, origin); }
    if (event.event !== "charge.success") return json({ received: true }, 200, origin);
    try {
      const result = await verifyAndFinalize(String(event.data?.reference || ""), event.data);
      return json({ received: true, status: result.status }, 200, origin);
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Webhook processing failed" }, 400, origin);
    }
  }

  let body: any;
  try { body = JSON.parse(new TextDecoder().decode(raw)); }
  catch { return json({ error: "Invalid request" }, 400, origin); }

  if (body.action === "initialize") {
    try {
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

      const reference = "TUF_" + crypto.randomUUID().replaceAll("-", "");
      const { data: order, error: orderError } = await admin
        .from("shop_orders").select("id,order_number,amount_kes,customer_email").eq("id", created.order_id).single();
      if (orderError || !order) throw orderError || new Error("Order could not be loaded");

      const { error: paymentInsertError } = await admin.from("shop_payments").insert({
        order_id: order.id, reference, amount_kes: order.amount_kes, status: "initialized"
      });
      if (paymentInsertError) throw paymentInsertError;

      const callbackUrl = "https://timauunionfc.co.ke/shop.html?payment=return";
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
      return json({ error: error instanceof Error ? error.message : "Checkout could not be started" }, 400, origin);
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
