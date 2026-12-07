"use client";
import { useEffect, useRef, useState } from "react";
import { Server } from "lucide-react";
import { cn } from "@/lib/utils";
import { api, getServer, platform, serverEditable, setServer, setToken } from "@/components/companion/platform";

export interface Me { id: string; name: string; name_hi?: string; email: string; role: string; zone_id?: string | null }
export type Status = "sending" | "sent" | "lora" | "queued" | "failed";

/** Set after a sign-out, so the app does not sign straight back in as the demo foreman. */
export const NO_AUTO_KEY = "trana-no-auto-login";

export function SignIn({ onDone }: { onDone: (u: Me) => void }) {
  const [auto, setAuto] = useState<"trying" | "off" | "available">("trying");
  const tried = useRef(false);
  const demo = async () => {
    const r = await api("/api/auth/demo", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ role: "foreman" }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.token) throw new Error(d.error ?? "Demo sign-in is off.");
    setToken(d.token);
    onDone(d.user);
  };
  // Auto sign-in as the demo foreman (sample site), unless the person signed out on purpose.
  useEffect(() => {
    if (tried.current) return;
    tried.current = true;
    let skip = false;
    try { skip = localStorage.getItem(NO_AUTO_KEY) === "1"; } catch { /* storage blocked */ }
    (async () => {
      try {
        const st = await api("/api/auth/demo").then((r) => r.json()).catch(() => ({ enabled: false }));
        if (!st.enabled) { setAuto("off"); return; }
        if (skip) { setAuto("available"); return; }
        await demo();
      } catch {
        setAuto("available");
      }
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- run once on open
  }, []);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [server, setSrv] = useState(() => getServer());
  const [showServer, setShowServer] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      if (serverEditable) setServer(server);
      const r = await api("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error ?? `Sign-in failed (${r.status})`);
      setToken(d.token);
      onDone(d.user);
    } catch (e) {
      setErr((e as Error).message === "Failed to fetch" ? "Cannot reach the server. Check the address and the internet." : (e as Error).message);
    } finally { setBusy(false); }
  };
  if (auto === "trying")
    return (
      <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col items-center justify-center bg-[#f7f3ea] px-6 text-center text-[#16130d]">
        <span className="orb size-20" data-state="thinking" />
        <p className="mt-6 text-[17px] font-medium">Signing in as the demo foreman…</p>
        <button onClick={() => setAuto("available")} className="mt-3 text-[14px] text-black/55 underline underline-offset-4">Use my own account</button>
      </main>
    );
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center bg-[#f7f3ea] px-6 pt-[var(--sat,0px)] text-[#16130d]">
      <div className="rise">
        <div className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- bundled Vite icon / static logo */}
          <img src={platform.native ? "./icon-192.png" : "/logo.jpg"} alt="" className="size-11 rounded-xl object-cover" />
          <div><p className="text-xl font-semibold tracking-tight">Trana</p><p className="text-[13px] text-black/55">For site foremen</p></div>
        </div>
        <h1 className="mt-8 text-[28px] leading-tight font-semibold tracking-tight">Sign in to report machine updates.</h1>
        <form onSubmit={submit} className="mt-6 space-y-3">
          <input className="h-12 w-full rounded-xl border border-black/10 bg-white px-4 text-[16px] outline-none focus:border-black/40" type="email" autoComplete="username" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          <input className="h-12 w-full rounded-xl border border-black/10 bg-white px-4 text-[16px] outline-none focus:border-black/40" type="password" autoComplete="current-password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          {serverEditable && (showServer
            ? <input className="h-12 w-full rounded-xl border border-black/10 bg-white px-4 text-[15px] outline-none focus:border-black/40" inputMode="url" placeholder="https://your-trana-server" value={server} onChange={(e) => setSrv(e.target.value)} />
            : <button type="button" onClick={() => setShowServer(true)} className="flex items-center gap-1.5 text-[13px] text-black/55"><Server className="size-3.5" />Server: {server}</button>)}
          {err && <p className="rounded-lg bg-red-50 px-3 py-2 text-[14px] text-red-700">{err}</p>}
          <button disabled={busy} className="press h-12 w-full rounded-xl bg-[#16130d] text-[16px] font-medium text-white disabled:opacity-60">{busy ? "Signing in…" : "Sign in"}</button>
          {auto === "available" && (
            <button type="button" disabled={busy} onClick={() => { setBusy(true); setErr(null); try { localStorage.removeItem(NO_AUTO_KEY); } catch { /* blocked */ } demo().catch((e) => setErr((e as Error).message)).finally(() => setBusy(false)); }}
              className="press h-12 w-full rounded-xl bg-[#f7c11e] text-[16px] font-medium text-[#16130d] disabled:opacity-60">Continue as demo foreman (Ramesh Kumar)</button>
          )}
        </form>
        <p className="mt-5 text-[13px] leading-relaxed text-black/50">Your project manager gives you the email and password.</p>
      </div>
    </main>
  );
}

export function StatusChip({ s }: { s: Status }) {
  const m: Record<Status, [string, string]> = {
    sending: ["Sending", "bg-black/5 text-black/60"],
    sent: ["Sent", "bg-emerald-100 text-emerald-800"],
    lora: ["Sent by LoRa", "bg-sky-100 text-sky-800"],
    queued: ["Waiting for network", "bg-amber-100 text-amber-900"],
    failed: ["Not sent", "bg-red-100 text-red-800"],
  };
  return <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11.5px] font-medium", m[s][1])}>{m[s][0]}</span>;
}
