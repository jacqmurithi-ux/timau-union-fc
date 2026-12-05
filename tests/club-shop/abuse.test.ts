import { clientIp, hashClientIp, verifyTurnstile } from "../../supabase/functions/club-shop/abuse.ts";

Deno.test("Turnstile accepts only successful checkout tokens for the club hostname", async () => {
  const fetcher = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    const form = init?.body as FormData;
    if (form.get("secret") !== "test-secret" || form.get("response") !== "valid-token") return new Response(JSON.stringify({ success: false }), { status: 200 });
    return new Response(JSON.stringify({ success: true, hostname: "timauunionfc.co.ke", action: "checkout" }), { status: 200 });
  }) as typeof fetch;
  if (!await verifyTurnstile("valid-token", "test-secret", "203.0.113.4", fetcher)) throw new Error("Valid test token rejected");
  if (await verifyTurnstile("invalid-token", "test-secret", "203.0.113.4", fetcher)) throw new Error("Invalid token accepted");
});

Deno.test("Turnstile rejects wrong hostname, wrong action and provider failures", async () => {
  for (const payload of [{ success: true, hostname: "attacker.example", action: "checkout" }, { success: true, hostname: "timauunionfc.co.ke", action: "other" }]) {
    const fetcher = (async () => new Response(JSON.stringify(payload), { status: 200 })) as typeof fetch;
    if (await verifyTurnstile("token", "secret", null, fetcher)) throw new Error("Mismatched token accepted");
  }
  const failed = (async () => new Response("unavailable", { status: 503 })) as typeof fetch;
  if (await verifyTurnstile("token", "secret", null, failed)) throw new Error("Provider failure accepted");
  if (await verifyTurnstile("", "secret", null)) throw new Error("Empty token accepted");
});

Deno.test("client IP extraction and keyed digest are stable and opaque", async () => {
  const ip = clientIp(new Request("https://example.test", { headers: { "x-forwarded-for": "203.0.113.8, 10.0.0.1" } }));
  if (ip !== "203.0.113.8") throw new Error("Forwarded client IP was not extracted");
  const a = await hashClientIp(ip!, "test-pepper");
  const b = await hashClientIp(ip!, "test-pepper");
  const c = await hashClientIp(ip!, "different-pepper");
  if (a !== b || a === c || !/^[a-f0-9]{64}$/.test(a)) throw new Error("IP digest is not stable and keyed");
});

Deno.test("isolated Turnstile hostnames are accepted only when explicitly configured", async () => {
  const fetcher = (async () => new Response(JSON.stringify({
    success: true, hostname: "localhost", action: "checkout",
  }), { status: 200 })) as typeof fetch;
  if (await verifyTurnstile("test-token", "test-secret", null, fetcher)) {
    throw new Error("Localhost accepted by production hostname defaults");
  }
  if (!await verifyTurnstile("test-token", "test-secret", null, fetcher, ["localhost"])) {
    throw new Error("Explicit isolated hostname was rejected");
  }
});

Deno.test("donation Turnstile requires its distinct donate action", async () => {
  const fetcher = (async () => new Response(JSON.stringify({
    success: true, hostname: "timauunionfc.co.ke", action: "donate",
  }), { status: 200 })) as typeof fetch;
  if (!await verifyTurnstile("donation-token", "test-secret", null, fetcher,
    ["timauunionfc.co.ke"], "donate")) throw new Error("Valid donation token rejected");
  if (await verifyTurnstile("donation-token", "test-secret", null, fetcher,
    ["timauunionfc.co.ke"], "checkout")) throw new Error("Donation token accepted for checkout");
});
