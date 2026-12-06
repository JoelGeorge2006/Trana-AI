-- Trana AI schema (24 JSONB document tables). Run once in Supabase -> SQL Editor.
-- Writes happen only server-side with SUPABASE_SERVICE_ROLE_KEY (service role bypasses RLS).
-- Operational dashboard tables allow anon SELECT for Supabase Realtime subscriptions;
-- sensitive tables (users, blobs) have RLS enabled with NO anon policy.

create table if not exists public.sites (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists sites_created_at_idx on public.sites (created_at);
alter table public.sites enable row level security;
drop policy if exists "public read" on public.sites;
create policy "public read" on public.sites for select to anon using (true);

create table if not exists public.zones (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists zones_created_at_idx on public.zones (created_at);
alter table public.zones enable row level security;
drop policy if exists "public read" on public.zones;
create policy "public read" on public.zones for select to anon using (true);

create table if not exists public.vendors (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists vendors_created_at_idx on public.vendors (created_at);
alter table public.vendors enable row level security;
drop policy if exists "public read" on public.vendors;
create policy "public read" on public.vendors for select to anon using (true);

create table if not exists public.machines (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists machines_created_at_idx on public.machines (created_at);
alter table public.machines enable row level security;
drop policy if exists "public read" on public.machines;
create policy "public read" on public.machines for select to anon using (true);

create table if not exists public.contracts (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists contracts_created_at_idx on public.contracts (created_at);
alter table public.contracts enable row level security;
drop policy if exists "public read" on public.contracts;
create policy "public read" on public.contracts for select to anon using (true);

create table if not exists public.schedule (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists schedule_created_at_idx on public.schedule (created_at);
alter table public.schedule enable row level security;
drop policy if exists "public read" on public.schedule;
create policy "public read" on public.schedule for select to anon using (true);

create table if not exists public.invoices (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists invoices_created_at_idx on public.invoices (created_at);
alter table public.invoices enable row level security;
drop policy if exists "public read" on public.invoices;
create policy "public read" on public.invoices for select to anon using (true);

create table if not exists public.usage_daily (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists usage_daily_created_at_idx on public.usage_daily (created_at);
alter table public.usage_daily enable row level security;
drop policy if exists "public read" on public.usage_daily;
create policy "public read" on public.usage_daily for select to anon using (true);

create table if not exists public.tag_state (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists tag_state_created_at_idx on public.tag_state (created_at);
alter table public.tag_state enable row level security;
drop policy if exists "public read" on public.tag_state;
create policy "public read" on public.tag_state for select to anon using (true);

create table if not exists public.packets (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists packets_created_at_idx on public.packets (created_at);
alter table public.packets enable row level security;
drop policy if exists "public read" on public.packets;
create policy "public read" on public.packets for select to anon using (true);

create table if not exists public.events (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists events_created_at_idx on public.events (created_at);
alter table public.events enable row level security;
drop policy if exists "public read" on public.events;
create policy "public read" on public.events for select to anon using (true);

create table if not exists public.photos (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists photos_created_at_idx on public.photos (created_at);
alter table public.photos enable row level security;

create table if not exists public.actions (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists actions_created_at_idx on public.actions (created_at);
alter table public.actions enable row level security;
drop policy if exists "public read" on public.actions;
create policy "public read" on public.actions for select to anon using (true);

create table if not exists public.emails (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists emails_created_at_idx on public.emails (created_at);
alter table public.emails enable row level security;
drop policy if exists "public read" on public.emails;
create policy "public read" on public.emails for select to anon using (true);

create table if not exists public.llm_calls (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists llm_calls_created_at_idx on public.llm_calls (created_at);
alter table public.llm_calls enable row level security;
drop policy if exists "public read" on public.llm_calls;
create policy "public read" on public.llm_calls for select to anon using (true);

create table if not exists public.mcp_calls (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists mcp_calls_created_at_idx on public.mcp_calls (created_at);
alter table public.mcp_calls enable row level security;
drop policy if exists "public read" on public.mcp_calls;
create policy "public read" on public.mcp_calls for select to anon using (true);

create table if not exists public.agent_runs (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists agent_runs_created_at_idx on public.agent_runs (created_at);
alter table public.agent_runs enable row level security;
drop policy if exists "public read" on public.agent_runs;
create policy "public read" on public.agent_runs for select to anon using (true);

-- v2/v3 tables: accounts, foreman voice logs, recommendations, issues, documents, clauses, blobs
create table if not exists public.users (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists users_created_at_idx on public.users (created_at);
alter table public.users enable row level security;
-- No anon SELECT policy on users (contains password_hash).

create table if not exists public.blobs (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists blobs_created_at_idx on public.blobs (created_at);
alter table public.blobs enable row level security;
-- No anon SELECT policy on blobs; served authenticated via /api/blobs/[id].

create table if not exists public.voice_logs (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists voice_logs_created_at_idx on public.voice_logs (created_at);
alter table public.voice_logs enable row level security;
drop policy if exists "public read" on public.voice_logs;
create policy "public read" on public.voice_logs for select to anon using (true);

create table if not exists public.recommendations (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists recommendations_created_at_idx on public.recommendations (created_at);
alter table public.recommendations enable row level security;
drop policy if exists "public read" on public.recommendations;
create policy "public read" on public.recommendations for select to anon using (true);

create table if not exists public.issues (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists issues_created_at_idx on public.issues (created_at);
alter table public.issues enable row level security;
drop policy if exists "public read" on public.issues;
create policy "public read" on public.issues for select to anon using (true);

create table if not exists public.documents (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists documents_created_at_idx on public.documents (created_at);
alter table public.documents enable row level security;
drop policy if exists "public read" on public.documents;
create policy "public read" on public.documents for select to anon using (true);

create table if not exists public.clauses (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists clauses_created_at_idx on public.clauses (created_at);
alter table public.clauses enable row level security;
drop policy if exists "public read" on public.clauses;
create policy "public read" on public.clauses for select to anon using (true);

-- Realtime: push row changes to open dashboards.
do $$ begin
  begin alter publication supabase_realtime add table public.packets; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.tag_state; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.voice_logs; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.recommendations; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.emails; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.mcp_calls; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.agent_runs; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.actions; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.machines; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.sites; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.contracts; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.invoices; exception when duplicate_object then null; end;
end $$;
