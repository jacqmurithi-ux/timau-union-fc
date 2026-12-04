import {
  paystackHmacSha512,
  safeEqual,
  verifyPaystackTransaction,
  verifyPaystackWebhookSignature,
} from "../../supabase/functions/club-shop/paystack.ts";

const secret = "sk_test_ci_only_not_a_real_secret";
const webhookSecret = "whsec_ci_only_not_a_real_signing_secret";
const reference = "TUF_1234567890abcdef";
const encoder = new TextEncoder();
const eventBody = encoder.encode(JSON.stringify({
  event: "charge.success",
  data: { reference, status: "success", amount: 12500, currency: "KES" },
}));
const successEnvelope = {
  status: true,
  data: { reference, status: "success", amount: 12500, currency: "KES" },
};
const mockFetch = (payload: unknown, ok = true): typeof fetch => (async () =>
  new Response(JSON.stringify(payload), { status: ok ? 200 : 400 })) as typeof fetch;

Deno.test("current Paystack-Signature accepts a valid timestamped raw-body HMAC", async () => {
  const timestamp = "1764400000";
  const signedBody = encoder.encode(timestamp + "." + new TextDecoder().decode(eventBody));
  const signature = await paystackHmacSha512(webhookSecret, signedBody);
  const header = `t=${timestamp},v1=whk_test123:${signature}`;
  const valid = await verifyPaystackWebhookSignature(eventBody, {
    webhookSecret,
    paystackSignature: header,
    nowSeconds: Number(timestamp),
  });
  if (!valid) throw new Error("Valid timestamped Paystack signature was rejected");
});

Deno.test("current Paystack-Signature accepts any matching v1 during key rotation", async () => {
  const timestamp = "1764400000";
  const signedBody = encoder.encode(timestamp + "." + new TextDecoder().decode(eventBody));
  const signature = await paystackHmacSha512(webhookSecret, signedBody);
  const header = `t=${timestamp},v1=whk_old:00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000,v1=whk_current:${signature}`;
  if (!await verifyPaystackWebhookSignature(eventBody, { webhookSecret, paystackSignature: header, nowSeconds: Number(timestamp) })) {
    throw new Error("Matching rotated v1 signature was rejected");
  }
});

Deno.test("current Paystack-Signature rejects modified body, wrong secret and malformed headers", async () => {
  const timestamp = "1764400000";
  const signature = await paystackHmacSha512(webhookSecret, encoder.encode(timestamp + "." + new TextDecoder().decode(eventBody)));
  const header = `t=${timestamp},v1=whk_test123:${signature}`;
  const modified = encoder.encode(new TextDecoder().decode(eventBody) + " ");
  if (await verifyPaystackWebhookSignature(modified, { webhookSecret, paystackSignature: header, nowSeconds: Number(timestamp) })) throw new Error("Modified body accepted");
  if (await verifyPaystackWebhookSignature(eventBody, { webhookSecret: "wrong-secret", paystackSignature: header, nowSeconds: Number(timestamp) })) throw new Error("Wrong webhook secret accepted");
  if (await verifyPaystackWebhookSignature(eventBody, { webhookSecret, paystackSignature: "t=bad,v1=whk_test123:xyz", nowSeconds: Number(timestamp) })) throw new Error("Malformed modern signature accepted");
});

Deno.test("current Paystack-Signature rejects stale and future timestamps outside five minutes", async () => {
  const timestamp = "1764400000";
  const signature = await paystackHmacSha512(webhookSecret, encoder.encode(timestamp + "." + new TextDecoder().decode(eventBody)));
  const header = `t=${timestamp},v1=whk_test123:${signature}`;
  if (await verifyPaystackWebhookSignature(eventBody, { webhookSecret, paystackSignature: header, nowSeconds: Number(timestamp) + 301 })) throw new Error("Stale webhook accepted");
  if (await verifyPaystackWebhookSignature(eventBody, { webhookSecret, paystackSignature: header, nowSeconds: Number(timestamp) - 301 })) throw new Error("Future-dated webhook accepted");
});

Deno.test("legacy X-Paystack-Signature remains supported with the API secret", async () => {
  const signature = await paystackHmacSha512(secret, eventBody);
  if (!await verifyPaystackWebhookSignature(eventBody, { paystackSecret: secret, legacySignature: signature })) {
    throw new Error("Valid legacy X-Paystack-Signature was rejected");
  }
  if (await verifyPaystackWebhookSignature(eventBody, { paystackSecret: "wrong-secret", legacySignature: signature })) {
    throw new Error("Legacy signature with wrong API secret was accepted");
  }
});

Deno.test("current signature is not downgraded to legacy when its validation fails", async () => {
  const legacy = await paystackHmacSha512(secret, eventBody);
  if (await verifyPaystackWebhookSignature(eventBody, {
    webhookSecret,
    paystackSecret: secret,
    paystackSignature: "t=1764400000,v1=whk_test123:" + legacy,
    legacySignature: legacy,
    nowSeconds: 1764400000,
  })) throw new Error("Invalid modern header was accepted via legacy fallback");
});

Deno.test("constant-time comparison helper handles equal, unequal and different-length strings", () => {
  if (!safeEqual("abcdef", "abcdef")) throw new Error("Equal strings rejected");
  if (safeEqual("abcdef", "abcdeg")) throw new Error("Unequal strings accepted");
  if (safeEqual("abc", "abcd")) throw new Error("Different lengths accepted");
});

Deno.test("callback verification accepts a successful matching KES transaction", async () => {
  const verified = await verifyPaystackTransaction(reference, secret, 125, mockFetch(successEnvelope));
  if (verified.reference !== reference || verified.status !== "success") throw new Error("Verified transaction mismatch");
});

Deno.test("callback verification sends secret server-side and URL-encodes reference", async () => {
  let seenUrl = "";
  let seenAuthorization = "";
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    seenUrl = String(input);
    seenAuthorization = new Headers(init?.headers).get("authorization") || "";
    return new Response(JSON.stringify(successEnvelope), { status: 200 });
  }) as typeof fetch;
  await verifyPaystackTransaction(reference, secret, 125, fetcher);
  if (!seenUrl.endsWith(encodeURIComponent(reference))) throw new Error("Reference was not URL encoded");
  if (seenAuthorization !== "Bearer " + secret) throw new Error("Secret was not sent as server-side bearer auth");
});

Deno.test("callback verification rejects pending and failed transactions", async () => {
  for (const status of ["pending", "failed"]) {
    let rejected = false;
    try {
      await verifyPaystackTransaction(reference, secret, 125, mockFetch({
        status: true,
        data: { ...successEnvelope.data, status },
      }));
    } catch { rejected = true; }
    if (!rejected) throw new Error(status + " transaction was accepted");
  }
});

Deno.test("callback verification rejects provider, reference, amount and currency mismatches", async () => {
  const cases = [
    { status: false, data: successEnvelope.data },
    { status: true, data: { ...successEnvelope.data, reference: "TUF_DIFFERENT123" } },
    { status: true, data: { ...successEnvelope.data, amount: 12499 } },
    { status: true, data: { ...successEnvelope.data, currency: "NGN" } },
    { status: true, data: { ...successEnvelope.data, amount: Number.MAX_SAFE_INTEGER + 1 } },
  ];
  for (const payload of cases) {
    let rejected = false;
    try { await verifyPaystackTransaction(reference, secret, 125, mockFetch(payload)); }
    catch { rejected = true; }
    if (!rejected) throw new Error("Invalid Paystack response was accepted: " + JSON.stringify(payload));
  }
});

Deno.test("callback verification rejects invalid references and provider HTTP errors", async () => {
  let invalidReferenceRejected = false;
  try { await verifyPaystackTransaction("bad", secret, 125, mockFetch(successEnvelope)); }
  catch { invalidReferenceRejected = true; }
  if (!invalidReferenceRejected) throw new Error("Malformed reference accepted");

  let httpErrorRejected = false;
  try { await verifyPaystackTransaction(reference, secret, 125, mockFetch(successEnvelope, false)); }
  catch { httpErrorRejected = true; }
  if (!httpErrorRejected) throw new Error("Provider HTTP error accepted");
});
