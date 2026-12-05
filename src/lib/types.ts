export type MachineType = "scissor_lift" | "boom_lift" | "dg_set" | "compressor" | "lighting_tower";
export type MachineSource = "live_tag" | "simulated";
export type Status = "working" | "idle" | "red" | "offhired" | "no_signal";

export const TYPE_LABEL: Record<MachineType, string> = {
  scissor_lift: "Scissor lift",
  boom_lift: "Boom lift",
  dg_set: "DG set",
  compressor: "Air compressor",
  lighting_tower: "Lighting tower",
};

export interface Citation {
  kind: "contract" | "schedule" | "packet" | "photo" | "invoice" | "event" | "usage";
  doc_id: string;
  locator: string; // clause no, row no, timestamp, line no
  quote?: string;
}

export interface Site {
  id: string;
  name: string;
  anchor: string; // ISO; sample data is laid out relative to this
  time_offset_ms: number;
  show_sim: boolean;
  site_polygon: [number, number][]; // [lat, lon]
  is_sample: boolean;
}

export interface Zone {
  id: string;
  name: string;
  polygon: [number, number][];
}

export interface Vendor {
  id: string;
  name: string;
  email: string;
  is_sample: boolean;
}

export type ContractKey =
  | "rate_per_cycle"
  | "cycle_days"
  | "min_hire_days"
  | "notice_days"
  | "mob_demob"
  | "hour_cap"
  | "extra_hour_rate";

export interface ContractField {
  key: ContractKey;
  value: number | null;
  unit: string;
  clause: string;
  quote: string;
  confidence: number;
  source: string; // "seed" or model id
  verified_quote?: boolean; // quote found verbatim in the document
}

export interface Contract {
  id: string;
  vendor_id: string;
  machine_id: string;
  title: string;
  doc_text: string;
  fields: ContractField[];
  extracted_by: string; // "seed" | model id
  extracted_at: string;
  is_sample: boolean;
  seed_fields?: ContractField[]; // kept for comparison after a Claude re-extraction
}

export interface Machine {
  id: string; // SL-07
  type: MachineType;
  label: string; // "Scissor lift, 10 m class"
  vendor_id: string;
  contract_id: string;
  zone_id: string;
  tag_id?: string; // SL07
  source: MachineSource;
  on_hire_from: string;
  offhired_at?: string;
  hour_meter_base: number;
  sim?: { working: boolean; last_worked_at: string; left_site_at?: string; hours_per_day: number };
}

export interface ScheduleActivity {
  id: string;
  name: string;
  zone_id: string;
  equipment_type: MachineType;
  qty: number;
  start: string;
  end: string;
  float_days: number; // may start this many days earlier
  slip_days: number; // historically slips up to this many days
  assigned: string[];
  source_row: string;
  is_sample: boolean;
  source: string; // seed | model
}

export interface InvoiceLine {
  line_no: number;
  machine_id: string | null; // null = could not be matched
  raw_ref: string;
  description: string;
  billed_from: string;
  billed_to: string;
  billed_days: number;
  billed_hours?: number;
  meter_start?: number;
  meter_end?: number;
  amount: number;
}

export interface Invoice {
  id: string;
  number: string;
  vendor_id: string;
  issued: string;
  lines: InvoiceLine[];
  doc_text: string;
  is_sample: boolean;
  source: string;
}

export interface UsageDaily {
  id: string; // machine:date
  machine_id: string;
  date: string; // YYYY-MM-DD IST
  hours: number;
  source: "tag";
}

export interface TagState {
  id: string; // machine id
  tag_id: string;
  first_seen: string;
  last_seen: string;
  st: number;
  last_worked_at?: string;
  lat?: number;
  lon?: number;
  fix: number;
  zone_id?: string;
  on_site: boolean;
  bat?: number;
  rssi?: number;
  gw?: string;
  last_seq?: number;
}

export interface Packet {
  id: string; // tag:seq
  tag_id: string;
  machine_id: string | null;
  st: number;
  wsec: number;
  lat?: number;
  lon?: number;
  fix: number;
  btn: number;
  seq: number;
  bat?: number;
  rssi?: number;
  gw?: string;
  received_at: string;
}

export interface SiteEvent {
  id: string;
  machine_id: string;
  kind: "left_site" | "button" | "offhire" | "state_change" | "returned_site";
  at: string;
  data?: Record<string, unknown>;
}

export interface MeterPhoto {
  id: string;
  machine_id: string;
  created_at: string;
  data_url: string;
  synthetic: boolean;
  status: "pending" | "read" | "needs_review" | "failed";
  reading?: number | null;
  reading_low?: number | null;
  reading_high?: number | null;
  confidence?: number;
  model?: string;
  notes?: string;
}

export interface ActionRecord {
  id: string; // decision key
  status: "approved" | "dismissed" | "done" | "credit_received";
  at: string;
  note?: string;
  verified_savings?: number;
  machine_id?: string;
  source?: MachineSource;
}

export interface Email {
  id: string;
  kind: "offhire" | "dispute";
  machine_id: string;
  invoice_id?: string;
  decision_key?: string;
  to: string;
  subject: string;
  body: string;
  attachment_name: string;
  attachment_csv: string;
  status: "draft" | "approved" | "sent" | "failed";
  trigger: "button" | "agent" | "user" | "app";
  seq?: number;
  gw?: string;
  ack?: boolean;
  drafted_by: string;
  caution?: string;
  created_at: string;
  sent_at?: string;
  provider_id?: string;
  error?: string;
  savings_low?: number;
}

export interface LlmCall {
  id: string;
  purpose: string;
  model: string;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number;
  ms: number;
  ok: boolean;
  error?: string;
  created_at: string;
}

export interface McpCall {
  id: string;
  caller: string;
  tool: string;
  args: unknown;
  response: unknown;
  ms: number;
  note?: string;
  created_at: string;
}

export interface AgentRun {
  id: string;
  kind: "extract_contract" | "extract_invoice" | "extract_schedule" | "read_photo" | "draft_email";
  status: "pending" | "running" | "done" | "failed";
  attempt: number;
  input: Record<string, unknown>;
  steps: { at: string; msg: string }[];
  result?: unknown;
  error?: string;
  created_at: string;
  updated_at: string;
}

export interface Tables {
  sites: Site;
  zones: Zone;
  vendors: Vendor;
  machines: Machine;
  contracts: Contract;
  schedule: ScheduleActivity;
  invoices: Invoice;
  usage_daily: UsageDaily;
  tag_state: TagState;
  packets: Packet;
  events: SiteEvent;
  photos: MeterPhoto;
  actions: ActionRecord;
  emails: Email;
  llm_calls: LlmCall;
  mcp_calls: McpCall;
  agent_runs: AgentRun;
}
export type TableName = keyof Tables;
