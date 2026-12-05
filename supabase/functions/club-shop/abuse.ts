export type TurnstileResult = { success: boolean; hostname?: string; action?: string };

export async function verifyTurnstile(
  token: string,
  secret: string,
  remoteIp: string | null,
  fetcher: typeof fetch = fetch,
  allowedHostnames: string[] = ["timauunionfc.co.ke", "www.timauunionfc.co.ke"],\n  expectedAction = "checkout",
): Promise<boolean> {
  if (!token || token.length > 2048 || !secret) return false;
  const form = new FormData();
  form.set("secret", secret);
  form.set("response", token);
  if (remoteIp) form.set("remoteip", remoteIp);
  let response: Response;
  try {
    response = await fetcher("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: form,
    });
  } catch {
    return false;
  }
  if (!response.ok) return false;
  let result: TurnstileResult;
  try { result = await response.json() as TurnstileResult; }
  catch { return false; }
  return result.success === true
    && allowedHostnames.includes(result.hostname || "")
    && result.action === expectedAction;
}

export async function hashClientIp(ip: string, pepper: string): Promise<string> {
  if (!ip || !pepper) throw new Error("IP rate-limit identity is unavailable");
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(pepper + ":" + ip),
  );
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function clientIp(req: Request): string | null {
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const cloudflare = req.headers.get("cf-connecting-ip")?.trim();
  const real = req.headers.get("x-real-ip")?.trim();
  const candidate = cloudflare || forwarded || real;
  return candidate && candidate.length <= 64 ? candidate : null;
}
