"use client";
import { createClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Snapshot } from "@/lib/engine";

export type { Snapshot, MachineView, Decision, InvoiceAudit, AuditLine } from "@/lib/engine";

// ---------------------------------------------------------------- admin PIN (per-viewer convenience)
const PIN_KEY = "trana-admin-pin";
const pinListeners = new Set<() => void>();
export function getPin(): string {
  try { return localStorage.getItem(PIN_KEY) ?? ""; } catch { return ""; }
}
export function setPin(p: string) {
  try { if (p) localStorage.setItem(PIN_KEY, p); else localStorage.removeItem(PIN_KEY); } catch {}
  pinListeners.forEach((f) => f());
}
export function usePin() {
  return useSyncExternalStore(
    (cb) => { pinListeners.add(cb); return () => pinListeners.delete(cb); },
    getPin,
    () => "",
  );
}

export class ApiError extends Error { constructor(msg: string, public status: number) { super(msg); } }

export async function api<T = unknown>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-admin-pin": getPin() },
    body: JSON.stringify(body ?? {}),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError((j as { error?: string }).error ?? `HTTP ${res.status}`, res.status);
  return j as T;
}

// ---------------------------------------------------------------- live snapshot
const SB_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SB_ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const LIVE_TABLES = ["packets", "tag_state", "voice_logs", "recommendations", "emails", "mcp_calls", "agent_runs", "actions", "machines", "sites", "contracts", "invoices"];
let _sbClient: ReturnType<typeof createClient> | null = null;
const getBrowserSupabase = () => (SB_URL && SB_ANON ? (_sbClient ??= createClient(SB_URL, SB_ANON)) : null);

export function useSnapshot() {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [realtime, setRealtime] = useState(false);
  const inflight = useRef(false);

  const refresh = useCallback(async () => {
    if (inflight.current) return;
    inflight.current = true;
    try {
      const res = await fetch("/api/state", { cache: "no-store" });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? `HTTP ${res.status}`);
      setSnap(j);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      inflight.current = false;
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    refresh();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cleanup = () => {};
    const sb = getBrowserSupabase();
    if (sb) {
      const ch = sb.channel(`trana-live-${Math.random().toString(36).slice(2, 8)}`);
      for (const t of LIVE_TABLES)
        ch.on("postgres_changes", { event: "*", schema: "public", table: t }, () => {
          clearTimeout(timer);
          timer = setTimeout(refresh, 250);
        });
      ch.subscribe((s) => setRealtime(s === "SUBSCRIBED"));
      cleanup = () => { void sb.removeChannel(ch); };
    }
    const poll = setInterval(refresh, sb ? 15000 : 2000);
    return () => { clearInterval(poll); clearTimeout(timer); cleanup(); };
  }, [refresh]);

  return { snap, error, refresh, realtime };
}

/** Ticks every `ms` so counters can animate between snapshots. */
export function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}
