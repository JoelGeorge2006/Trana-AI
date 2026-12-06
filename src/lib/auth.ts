import { createHash, timingSafeEqual } from "crypto";
import { sessionFrom } from "./session";

const eq = (a: string, b: string) => {
  const x = createHash("sha256").update(a).digest();
  const y = createHash("sha256").update(b).digest();
  return timingSafeEqual(x, y);
};

export function adminPin(): string | null {
  if (process.env.ADMIN_PIN) return process.env.ADMIN_PIN;
  return process.env.NODE_ENV === "production" ? null : "0000";
}

/** Returns an error Response if the request lacks a valid admin PIN, otherwise null. */
/** Allows a signed-in user, or the site PIN (kept for the gateway tools and old clients). */
export function requirePin(req: Request): Response | null {
  if (sessionFrom(req)) return null;
  const pin = adminPin();
  if (!pin) return Response.json({ error: "ADMIN_PIN is not configured on the server; actions are disabled." }, { status: 503 });
  const got = req.headers.get("x-admin-pin") ?? "";
  if (!got || !eq(got, pin)) return Response.json({ error: "Admin PIN required" }, { status: 401 });
  return null;
}

/** Gateway bearer tokens: GATEWAY_TOKENS="GW-01:secret1,GW-02:secret2". Returns the gateway id or null. */
export function gatewayFor(req: Request): string | null {
  const auth = req.headers.get("authorization") ?? "";
  const token = auth.replace(/^Bearer\s+/i, "").trim();
  if (!token) return null;
  const list = (process.env.GATEWAY_TOKENS ?? (process.env.NODE_ENV === "production" ? "" : "GW-01:dev-gateway-token"))
    .split(",").map((s) => s.trim()).filter(Boolean);
  for (const entry of list) {
    const i = entry.indexOf(":");
    if (i > 0 && eq(entry.slice(i + 1), token)) return entry.slice(0, i);
  }
  return null;
}

export const bad = (msg: string, status = 400) => Response.json({ error: msg }, { status });
