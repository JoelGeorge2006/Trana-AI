"use client";
import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

export function LoginForm({ demo }: { demo: boolean }) {
  const router = useRouter();
  const next = useSearchParams().get("next") || "/";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      if (j.user.role !== "admin") throw new Error("This website is for the site office. Foremen use the Trana phone app.");
      router.replace(next.startsWith("/") ? next : "/");
      router.refresh();
    } catch (e2) { setErr((e2 as Error).message); setBusy(false); }
  };
  const field = "h-12 w-full rounded-full bg-[#e9e7e1] px-5 text-[14px] text-zinc-900 outline-none placeholder:text-zinc-500 focus-visible:ring-2 focus-visible:ring-zinc-900/30";
  return (
    <form onSubmit={submit} className="mt-8 space-y-3">
      <input className={field} type="email" autoComplete="email" placeholder="Enter email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      <input className={field} type="password" autoComplete="current-password" placeholder="Enter password" value={password} onChange={(e) => setPassword(e.target.value)} required />
      {err && <p className="text-[13px] text-red-700">{err}</p>}
      <button disabled={busy} className="press h-12 w-full rounded-full bg-zinc-900 text-[14px] font-medium text-white disabled:bg-[#6e6d6a]">{busy ? "Signing in…" : "Sign in"}</button>
      {demo && (
        <p className="pt-1 text-[12.5px] leading-relaxed text-zinc-600">
          Demo site office: <button type="button" className="font-medium text-[#2f5fc4] hover:underline" onClick={() => { setEmail("admin@trana.site"); setPassword("trana-admin"); }}>admin@trana.site · trana-admin</button>
          <br />Foremen sign in on the Trana phone app.
        </p>
      )}
    </form>
  );
}
