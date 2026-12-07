import { ensureSeeded } from "@/lib/store";
import { SESSION_COOKIE, findUserByEmail, signSession, verifyPassword } from "@/lib/session";

/** Body: { email, password } → sets the session cookie; also returns the token for the phone app. */
export async function POST(req: Request) {
  await ensureSeeded();
  const b = (await req.json().catch(() => null)) as { email?: string; password?: string } | null;
  const u = b?.email ? await findUserByEmail(b.email) : null;
  if (!u || !b?.password || !verifyPassword(b.password, u.password_hash)) return Response.json({ error: "Email or password is wrong." }, { status: 401 });
  const token = signSession(u);
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return Response.json(
    { token, user: { id: u.id, email: u.email, name: u.name, name_hi: u.name_hi, role: u.role, zone_id: u.zone_id } },
    { headers: { "Set-Cookie": `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 24 * 14}${secure}` } },
  );
}
