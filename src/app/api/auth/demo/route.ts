import { ensureSeeded } from "@/lib/store";
import { SESSION_COOKIE, signSession } from "@/lib/session";

/** Demo sign-in is on in development, or when SHOW_DEMO_ACCOUNTS=1 (set it to 0 on a real site). */
const enabled = () => process.env.NODE_ENV !== "production" || process.env.SHOW_DEMO_ACCOUNTS === "1";
const DEMO_USER = { foreman: "u-fm-b", admin: "u-admin" } as const;

/** GET → { enabled }. */
export async function GET() {
  return Response.json({ enabled: enabled() });
}

/**
 * One-tap demo sign-in for the sample site. Body: { role: "foreman" | "admin" }.
 * Returns { token, user } like /api/auth/login, and sets the session cookie.
 */
export async function POST(req: Request) {
  if (!enabled()) return Response.json({ error: "Demo sign-in is off on this server." }, { status: 404 });
  const b = (await req.json().catch(() => ({}))) as { role?: "foreman" | "admin" };
  const store = await ensureSeeded();
  const u = await store.get("users", DEMO_USER[b.role === "admin" ? "admin" : "foreman"]);
  if (!u) return Response.json({ error: "Demo account not found." }, { status: 404 });
  const token = signSession(u);
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return Response.json(
    { token, user: { id: u.id, email: u.email, name: u.name, name_hi: u.name_hi, role: u.role, zone_id: u.zone_id }, demo: true },
    { headers: { "Set-Cookie": `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 24 * 14}${secure}` } },
  );
}
