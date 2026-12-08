import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { buildSeed, demoEmails } from "./seed";
import type { TableName, Tables } from "./types";

export interface ListOpts {
  latest?: number; // newest N rows (by insertion time)
}

export interface Store {
  kind: "supabase" | "memory";
  all<T extends TableName>(t: T, o?: ListOpts): Promise<Tables[T][]>;
  get<T extends TableName>(t: T, id: string): Promise<Tables[T] | null>;
  /** returns false if a row with this id already exists */
  insert<T extends TableName>(t: T, row: Tables[T]): Promise<boolean>;
  upsert<T extends TableName>(t: T, row: Tables[T]): Promise<void>;
  update<T extends TableName>(t: T, id: string, patch: Partial<Tables[T]>): Promise<void>;
  remove<T extends TableName>(t: T, id: string): Promise<void>;
  reset(anchorMs?: number, keepLive?: boolean): Promise<void>;
}

const ALL_TABLES: TableName[] = [
  "users", "voice_logs", "issues", "blobs", "documents", "clauses", "recommendations",
  "sites", "zones", "vendors", "machines", "contracts", "schedule", "invoices", "usage_daily", "tag_state",
  "packets", "events", "photos", "actions", "emails", "llm_calls", "mcp_calls", "agent_runs",
];
/** Tables that hold live evidence; a sample-site reseed keeps them unless asked otherwise. */
const LIVE_TABLES: TableName[] = ["users", "voice_logs", "issues", "blobs", "recommendations", "usage_daily", "tag_state", "packets", "photos", "llm_calls", "mcp_calls", "agent_runs"];

type Row = { id: string };

// ---------------------------------------------------------------- memory (local dev only)
class MemoryStore implements Store {
  kind = "memory" as const;
  private db = new Map<TableName, Map<string, Row>>();
  constructor() {
    this.seed(Date.now(), false);
  }
  private tbl(t: TableName) {
    let m = this.db.get(t);
    if (!m) this.db.set(t, (m = new Map()));
    return m;
  }
  private seed(anchor: number, keepLive: boolean) {
    for (const t of ALL_TABLES) if (!(keepLive && LIVE_TABLES.includes(t))) this.db.set(t, new Map());
    const s = buildSeed(anchor);
    for (const [t, rows] of Object.entries(s)) for (const r of rows as Row[]) this.tbl(t as TableName).set(r.id, structuredClone(r));
  }
  async all<T extends TableName>(t: T, o?: ListOpts) {
    const rows = [...this.tbl(t).values()] as Tables[T][];
    return structuredClone(o?.latest ? rows.slice(-o.latest) : rows);
  }
  async get<T extends TableName>(t: T, id: string) {
    const r = this.tbl(t).get(id);
    return r ? (structuredClone(r) as Tables[T]) : null;
  }
  async insert<T extends TableName>(t: T, row: Tables[T]) {
    const m = this.tbl(t);
    if (m.has((row as Row).id)) return false;
    m.set((row as Row).id, structuredClone(row) as Row);
    return true;
  }
  async upsert<T extends TableName>(t: T, row: Tables[T]) {
    const m = this.tbl(t);
    m.delete((row as Row).id); // keep insertion order = recency
    m.set((row as Row).id, structuredClone(row) as Row);
  }
  async update<T extends TableName>(t: T, id: string, patch: Partial<Tables[T]>) {
    const m = this.tbl(t);
    const r = m.get(id);
    if (r) m.set(id, { ...r, ...structuredClone(patch) });
  }
  async remove<T extends TableName>(t: T, id: string) {
    this.tbl(t).delete(id);
  }
  async reset(anchor = Date.now(), keepLive = true) {
    this.seed(anchor, keepLive);
  }
}

// ---------------------------------------------------------------- supabase
// Each table is (id text primary key, data jsonb, created_at timestamptz). See supabase/schema.sql.
class SupabaseStore implements Store {
  kind = "supabase" as const;
  constructor(private sb: SupabaseClient) {}
  private unwrap<T>(rows: { id: string; data: object }[] | null): T[] {
    return (rows ?? []).map((r) => ({ ...(r.data as object), id: r.id }) as T);
  }
  async all<T extends TableName>(t: T, o?: ListOpts) {
    if (o?.latest) {
      const { data, error } = await this.sb.from(t).select("id,data").order("created_at", { ascending: false }).limit(o.latest);
      if (error) throw new Error(`${t}: ${error.message}`);
      return this.unwrap<Tables[T]>(data).reverse();
    }
    const out: Tables[T][] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await this.sb.from(t).select("id,data").order("created_at").range(from, from + 999);
      if (error) throw new Error(`${t}: ${error.message}`);
      out.push(...this.unwrap<Tables[T]>(data));
      if (!data || data.length < 1000) break;
    }
    return out;
  }
  async get<T extends TableName>(t: T, id: string) {
    const { data, error } = await this.sb.from(t).select("id,data").eq("id", id).maybeSingle();
    if (error) throw new Error(`${t}: ${error.message}`);
    return data ? ({ ...(data.data as object), id: data.id } as Tables[T]) : null;
  }
  async insert<T extends TableName>(t: T, row: Tables[T]) {
    const { error } = await this.sb.from(t).insert({ id: (row as Row).id, data: row });
    if (error) {
      if (error.code === "23505") return false;
      throw new Error(`${t}: ${error.message}`);
    }
    return true;
  }
  async upsert<T extends TableName>(t: T, row: Tables[T]) {
    const { error } = await this.sb.from(t).upsert({ id: (row as Row).id, data: row });
    if (error) throw new Error(`${t}: ${error.message}`);
  }
  async update<T extends TableName>(t: T, id: string, patch: Partial<Tables[T]>) {
    const cur = await this.get(t, id);
    if (!cur) return;
    const { error } = await this.sb.from(t).update({ data: { ...cur, ...patch } }).eq("id", id);
    if (error) throw new Error(`${t}: ${error.message}`);
  }
  async remove<T extends TableName>(t: T, id: string) {
    await this.sb.from(t).delete().eq("id", id);
  }
  async reset(anchor = Date.now(), keepLive = true) {
    for (const t of ALL_TABLES) {
      if (keepLive && LIVE_TABLES.includes(t)) continue;
      const { error } = await this.sb.from(t).delete().neq("id", "");
      if (error) throw new Error(`${t}: ${error.message}`);
    }
    const s = buildSeed(anchor);
    for (const [t, rows] of Object.entries(s)) {
      const payload = (rows as Row[]).map((r) => ({ id: r.id, data: r }));
      if (!payload.length) continue;
      const { error } = await this.sb.from(t).upsert(payload);
      if (error) throw new Error(`${t}: ${error.message}`);
    }
  }
}

const g = globalThis as unknown as { __tranaStore?: Store; __tranaDemoMail?: boolean };

export function getStore(): Store {
  if (g.__tranaStore) return g.__tranaStore;
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  g.__tranaStore =
    url && key
      ? new SupabaseStore(createClient(url, key, { auth: { persistSession: false } }))
      : new MemoryStore();
  return g.__tranaStore;
}

/** Supabase starts empty: seed the sample site on first use. */
export async function ensureSeeded() {
  const s = getStore();
  if (s.kind === "memory") return s;
  const site = await s.get("sites", "site-1");
  if (!site) await s.reset(Date.now(), true);
  else if (!g.__tranaDemoMail) {
    // Sites seeded before the demo emails existed get them once; insert skips ids already there.
    for (const e of demoEmails()) await s.insert("emails", e);
  }
  g.__tranaDemoMail = true;
  return s;
}
