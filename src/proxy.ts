import { NextResponse, type NextRequest } from "next/server";

/** Sends signed-out visitors to /login. APIs check the session themselves. */
const secret = () => process.env.AUTH_SECRET || process.env.SESSION_SECRET || (process.env.NODE_ENV === "production" ? "" : "dev-only-trana-secret-change-me");

async function valid(token: string | undefined) {
  if (!token || !secret()) return false;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret()), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload)));
  const want = btoa(String.fromCharCode(...mac)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  if (want !== sig) return false;
  try {
    const s = JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/"))) as { exp: number; role: string };
    return s.exp > Date.now() / 1000 && s.role === "admin";
  } catch { return false; }
}

export async function proxy(req: NextRequest) {
  if (await valid(req.cookies.get("trana_session")?.value)) return NextResponse.next();
  const url = new URL("/login", req.url);
  url.searchParams.set("next", req.nextUrl.pathname);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!api|_next|login|about|app|icons|models|audio|favicon|logo|halftone|brand|manifest|sw.js|.*\\.(?:png|jpg|jpeg|webp|svg|glb|ico|txt|pdf|m4a|mp3)$).*)"],
};
