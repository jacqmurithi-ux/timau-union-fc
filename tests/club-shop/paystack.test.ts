import {
  paystackHmacSha512,
  safeEqual,
  verifyPaystackTransaction,
  verifyPaystackWebhookSignature,
} from "../../supabase/functions/club-shop/paystack.ts";

const secret = "sk_test_ci_only_not_a_real_secret";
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

Deno.test("Paystack webhook HMAC accepts the exact raw body", async () => {
  const signature = await paystackHmacSha512(secret, eventBody);
  if (!await verifyPaystackWebhookSignature(secret, eventBody, signature)) {
    throw new Error("Valid SHA-512 HMAC was rejected");
  }
});

Deno.test("Paystack webhook HMAC rejects modified body, wrong secret and malformed signature", async () => {
  const signature = await paystackHmacSha512(secret, eventBody);
  const modified = encoder.encode(new TextDecoder().decode(eventBody) + " ");
  if (await verifyPaystackWebhookSignature(secret, modified, signature)) throw new Error("Modified body accepted");
  if (await verifyPaystackWebhookSignature("wrong-secret", eventBody, signature)) throw new Error("Wrong secret accepted");
  if (await verifyPaystackWebhookSignature(secret, eventBody, "xyz")) throw new Error("Malformed signature accepted");
  if (await verifyPaystackWebhookSignature(secret, eventBody, null)) throw new Error("Missing signature accepted");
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
