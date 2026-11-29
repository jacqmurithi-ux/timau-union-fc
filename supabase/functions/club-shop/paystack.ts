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
  const bodyBuffer = new Uint8Array(body).buffer as ArrayBuffer;
  const digest = await crypto.subtle.sign("HMAC", key, bodyBuffer);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
};

export const verifyPaystackWebhookSignature = async (
  rawBody: Uint8Array,
  options: {
    webhookSecret?: string | null;
    paystackSecret?: string | null;
    paystackSignature?: string | null;
    legacySignature?: string | null;
    nowSeconds?: number;
  },
): Promise<boolean> => {
  const modernHeader = options.paystackSignature;
  if (modernHeader) {
    // Current Paystack format: t=<unix>,v1=<key-id>:<HMAC>[,v1=...]
    const fields = modernHeader.split(",").map((part) => part.trim());
    const timestampField = fields.find((part) => part.startsWith("t="));
    const timestampText = timestampField?.slice(2) ?? "";
    if (!/^\d{10}$/.test(timestampText) || !options.webhookSecret) return false;
    const timestamp = Number(timestampText);
    const now = options.nowSeconds ?? Math.floor(Date.now() / 1000);
    if (!Number.isSafeInteger(timestamp) || Math.abs(now - timestamp) > 300) return false;

    const signatures = fields
      .filter((part) => part.startsWith("v1="))
      .map((part) => part.slice(3).split(":", 2))
      .filter((parts) => parts.length === 2 && /^whk_[A-Za-z0-9_-]+$/.test(parts[0]) && /^[a-f0-9]{128}$/i.test(parts[1]))
      .map((parts) => parts[1].toLowerCase());
    if (!signatures.length) return false;

    const prefix = new TextEncoder().encode(timestampText + ".");
    const signedBody = new Uint8Array(prefix.length + rawBody.length);
    signedBody.set(prefix);
    signedBody.set(rawBody, prefix.length);
    const expected = await paystackHmacSha512(options.webhookSecret, signedBody);
    return signatures.some((signature) => safeEqual(expected, signature));
  }

  // Legacy X-Paystack-Signature: HMAC of the raw body using the API secret.
  const legacy = options.legacySignature;
  if (!legacy || !options.paystackSecret || !/^[a-f0-9]{128}$/i.test(legacy)) return false;
  const expected = await paystackHmacSha512(options.paystackSecret, rawBody);
  return safeEqual(expected, legacy.toLowerCase());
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
