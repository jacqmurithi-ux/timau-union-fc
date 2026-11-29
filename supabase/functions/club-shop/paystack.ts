export type PaystackTransaction = {
  status: string;
  reference: string;
  amount: number;
  currency: string;
  [key: string]: unknown;
};

export type PaystackVerifyEnvelope = {
  status: boolean;
  data?: PaystackTransaction;
};

export const safeEqual = (a: string, b: string): boolean => {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return mismatch === 0;
};

export const paystackHmacSha512 = async (secret: string, body: Uint8Array): Promise<string> => {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-512" },
    false,
    ["sign"],
  );
  const digest = await crypto.subtle.sign("HMAC", key, body);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
};

export const verifyPaystackWebhookSignature = async (
  secret: string,
  rawBody: Uint8Array,
  suppliedSignature: string | null,
): Promise<boolean> => {
  if (!suppliedSignature || !/^[a-f0-9]{128}$/i.test(suppliedSignature)) return false;
  const expected = await paystackHmacSha512(secret, rawBody);
  return safeEqual(expected, suppliedSignature.toLowerCase());
};

export const verifyPaystackTransaction = async (
  reference: string,
  secret: string,
  expectedAmountKes: number,
  fetcher: typeof fetch = fetch,
): Promise<PaystackTransaction> => {
  if (!/^[A-Za-z0-9_-]{8,100}$/.test(reference)) throw new Error("Invalid payment reference");
  const response = await fetcher("https://api.paystack.co/transaction/verify/" + encodeURIComponent(reference), {
    headers: { Authorization: "Bearer " + secret },
  });
  let envelope: PaystackVerifyEnvelope;
  try {
    envelope = await response.json() as PaystackVerifyEnvelope;
  } catch {
    throw new Error("Invalid Paystack verification response");
  }
  if (!response.ok || !envelope.status || envelope.data?.status !== "success" || envelope.data?.reference !== reference) {
    throw new Error("Paystack has not confirmed this payment");
  }
  const amountMinor = Number(envelope.data.amount);
  if (!Number.isSafeInteger(amountMinor) || amountMinor !== Math.round(expectedAmountKes * 100) || envelope.data.currency !== "KES") {
    throw new Error("Payment amount or currency mismatch");
  }
  return envelope.data;
};
