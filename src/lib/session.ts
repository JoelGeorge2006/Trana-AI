/**
 * Accounts and sessions. Passwords: scrypt. Session: signed token
 * (base64url payload + HMAC-SHA256), sent as an HTTP-only cookie on the
 * website and as a Bearer token from the phone app.
 */
import { createHmac, timingSafeEqual } from "crypto";
export { hashPassword, verifyPassword } from "./password";
import { getStore } from "./store";
import type { Role, User } from "./types";

export const SESSION_COOKIE = "trana_session";
const TTL_S = 60 * 60 * 24 * 14;

export function authSecret() {
  const s = process.env.AUTH_SECRET || process.env.SESSION_SECRET;
  if (s) return s;
  if (process.env.NODE_ENV === "production") throw new Error("SESSION_SECRET (or AUTH_SECRET) is not set");
  return "dev-only-trana-secret-change-me";
}


export interface Session { uid: string; role: Role; name: string; zone_id?: string; exp: number }
const b64 = (s: string) => Buffer.from(s).toString("base64url");
export function signSession(u: Pick<User, "id" | "role" | "name" | "zone_id">) {
  const payload = b64(JSON.stringify({ uid: u.id, role: u.role, name: u.name, zone_id: u.zone_id, exp: Math.floor(Date.now() / 1000) + TTL_S } satisfies Session));
  const sig = createHmac("sha256", authSecret()).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}
export function verifyToken(token: string | undefined | null): Session | null {
  if (!token) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const want = createHmac("sha256", authSecret()).update(payload).digest("base64url");
  if (want.length !== sig.length || !timingSafeEqual(Buffer.from(want), Buffer.from(sig))) return null;
  try {
    const s = JSON.parse(Buffer.from(payload, "base64url").toString()) as Session;
    return s.exp > Date.now() / 1000 ? s : null;
  } catch { return null; }
}

/** Reads the session from the cookie or a Bearer token. */
export function sessionFrom(req: Request): Session | null {
  const auth = req.headers.get("authorization");
  if (auth?.startsWith("Bearer ")) { const s = verifyToken(auth.slice(7)); if (s) return s; }
  const m = /(?:^|;\s*)trana_session=([^;]+)/.exec(req.headers.get("cookie") ?? "");
  return verifyToken(m ? decodeURIComponent(m[1]) : null);
}

export function requireSession(req: Request, roles?: Role[]): Session | Response {
  const s = sessionFrom(req);
  if (!s) return Response.json({ error: "Sign in first." }, { status: 401 });
  if (roles && !roles.includes(s.role)) return Response.json({ error: "Your role cannot do this." }, { status: 403 });
  return s;
}

export async function findUserByEmail(email: string) {
  const users = await getStore().all("users");
  return users.find((u) => u.email.toLowerCase() === email.trim().toLowerCase()) ?? null;
}
