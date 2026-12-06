/**
 * SYNTHETIC SAMPLE SITE.
 * Every vendor, contract, schedule row and invoice here is a clearly-labelled sample
 * (vendor names are placeholders, emails use the reserved .example domain).
 * Live tags (SL-07, DG-02) get their usage ONLY from real packets via /api/ingest.
 */
import type {
  Contract, ContractField, DocClause, DocRecord, Invoice, InvoiceLine, User, Machine, MachineType, ScheduleActivity, Site, Tables, Vendor, Zone,
} from "./types";
import { simHoursBetween } from "./sim";
import { hashPassword } from "./password";
import { addDays, DAY, fmtDate, iso, istMidnight, ms } from "./util";

const C_LAT = 19.0662;
const C_LON = 72.8656;
const D = 0.0018;

const box = (lat0: number, lon0: number, lat1: number, lon1: number): [number, number][] => [
  [lat0, lon0], [lat0, lon1], [lat1, lon1], [lat1, lon0],
];

export function sitePolygonAround(lat: number, lon: number) {
  return {
    site: box(lat - D, lon - D, lat + D, lon + D),
    zones: [
      { id: "zone-a", name: "Zone A · Podium", polygon: box(lat, lon - D, lat + D, lon) },
      { id: "zone-b", name: "Zone B · Tower", polygon: box(lat, lon, lat + D, lon + D) },
      { id: "zone-c", name: "Zone C · Data hall", polygon: box(lat - D, lon, lat, lon + D) },
      { id: "zone-d", name: "Zone D · Yard", polygon: box(lat - D, lon - D, lat, lon) },
    ] as Zone[],
  };
}

const VENDORS: Vendor[] = [
  { id: "V-A", name: "Sample Rental Co. A", email: "offhire@sample-rental-a.example", is_sample: true },
  { id: "V-B", name: "Sample Rental Co. B", email: "hire.desk@sample-rental-b.example", is_sample: true },
  { id: "V-C", name: "Sample Power Hire Co. C", email: "billing@sample-power-c.example", is_sample: true },
];

interface Spec {
  id: string; type: MachineType; label: string; vendor: string; zone: string;
  live?: string; hireAgo: number; working?: boolean; idleDays?: number; offAgo?: number; hpd: number;
  rate: number; cycle: number; min: number; notice: number; mob: number; cap?: number; ehr?: number; meter: number;
}

const SPECS: Spec[] = [
  { id: "SL-07", type: "scissor_lift", label: "Scissor lift, 10 m class", vendor: "V-A", zone: "zone-b", live: "SL07", hireAgo: 19, hpd: 6, rate: 28000, cycle: 28, min: 28, notice: 2, mob: 7000, meter: 1180 },
  { id: "DG-02", type: "dg_set", label: "DG set, 62.5 kVA", vendor: "V-C", zone: "zone-a", live: "DG02", hireAgo: 10, hpd: 9, rate: 42000, cycle: 28, min: 28, notice: 3, mob: 12000, cap: 260, ehr: 450, meter: 3021 },
  { id: "SL-01", type: "scissor_lift", label: "Scissor lift, 10 m class", vendor: "V-A", zone: "zone-a", hireAgo: 40, working: true, hpd: 6.5, rate: 28000, cycle: 28, min: 28, notice: 2, mob: 7000, meter: 2210 },
  { id: "SL-02", type: "scissor_lift", label: "Scissor lift, 12 m class", vendor: "V-A", zone: "zone-c", hireAgo: 50, offAgo: 9, hpd: 6, rate: 53200, cycle: 28, min: 28, notice: 2, mob: 9000, meter: 1675 },
  { id: "SL-03", type: "scissor_lift", label: "Scissor lift, 10 m class", vendor: "V-B", zone: "zone-b", hireAgo: 30, working: true, hpd: 7, rate: 26600, cycle: 28, min: 28, notice: 2, mob: 6500, meter: 905 },
  { id: "SL-04", type: "scissor_lift", label: "Scissor lift, 10 m class", vendor: "V-A", zone: "zone-a", hireAgo: 25, idleDays: 3, hpd: 5.5, rate: 28000, cycle: 28, min: 28, notice: 2, mob: 7000, meter: 1432 },
  { id: "SL-05", type: "scissor_lift", label: "Scissor lift, 8 m class", vendor: "V-B", zone: "zone-d", hireAgo: 18, working: true, hpd: 5, rate: 22400, cycle: 28, min: 14, notice: 2, mob: 6000, meter: 610 },
  { id: "BL-01", type: "boom_lift", label: "Articulating boom lift, 16 m class", vendor: "V-B", zone: "zone-b", hireAgo: 35, working: true, hpd: 6, rate: 84000, cycle: 28, min: 28, notice: 3, mob: 18000, meter: 2890 },
  { id: "BL-02", type: "boom_lift", label: "Articulating boom lift, 16 m class", vendor: "V-B", zone: "zone-c", hireAgo: 22, idleDays: 1, hpd: 5, rate: 84000, cycle: 28, min: 28, notice: 3, mob: 18000, meter: 1544 },
  { id: "BL-03", type: "boom_lift", label: "Telescopic boom lift, 20 m class", vendor: "V-A", zone: "zone-a", hireAgo: 33, idleDays: 9, hpd: 6, rate: 98000, cycle: 28, min: 28, notice: 3, mob: 22000, meter: 3310 },
  { id: "DG-01", type: "dg_set", label: "DG set, 125 kVA", vendor: "V-C", zone: "zone-a", hireAgo: 45, working: true, hpd: 9, rate: 63000, cycle: 28, min: 28, notice: 3, mob: 15000, cap: 300, ehr: 600, meter: 5120 },
  { id: "DG-03", type: "dg_set", label: "DG set, 62.5 kVA", vendor: "V-C", zone: "zone-c", hireAgo: 15, working: true, hpd: 8, rate: 42000, cycle: 28, min: 28, notice: 3, mob: 12000, cap: 260, ehr: 450, meter: 1890 },
  { id: "DG-05", type: "dg_set", label: "DG set, 82.5 kVA", vendor: "V-C", zone: "zone-b", hireAgo: 58, working: true, hpd: 10, rate: 50400, cycle: 28, min: 28, notice: 3, mob: 13000, ehr: 520, meter: 4060 },
  { id: "AC-01", type: "compressor", label: "Air compressor, 400 cfm", vendor: "V-B", zone: "zone-b", hireAgo: 27, idleDays: 4, hpd: 5, rate: 7700, cycle: 7, min: 7, notice: 1, mob: 6000, meter: 760 },
  { id: "AC-02", type: "compressor", label: "Air compressor, 400 cfm", vendor: "V-B", zone: "zone-d", hireAgo: 12, working: true, hpd: 4.5, rate: 7700, cycle: 7, min: 7, notice: 1, mob: 6000, meter: 455 },
  { id: "LT-01", type: "lighting_tower", label: "Lighting tower, 4 × 1000 W", vendor: "V-A", zone: "zone-d", hireAgo: 34, idleDays: 12, hpd: 10, rate: 500, cycle: 1, min: 7, notice: 1, mob: 4000, meter: 1210 },
  { id: "LT-02", type: "lighting_tower", label: "Lighting tower, 4 × 1000 W", vendor: "V-A", zone: "zone-a", hireAgo: 20, working: true, hpd: 10, rate: 500, cycle: 1, min: 7, notice: 1, mob: 4000, meter: 880 },
  { id: "LT-03", type: "lighting_tower", label: "Lighting tower, 4 × 1000 W", vendor: "V-A", zone: "zone-c", hireAgo: 26, offAgo: 3, hpd: 10, rate: 500, cycle: 1, min: 7, notice: 1, mob: 4000, meter: 990 },
];

const n = (x: number) => x.toLocaleString("en-IN");

function contractFor(s: Spec, v: Vendor, hireStart: string, cap?: number) {
  const id = `HA-${s.id.replace("-", "")}`;
  const period = s.cycle === 1 ? "day" : s.cycle === 7 ? "week (7 days)" : `${s.cycle}-day period`;
  const q = {
    rate: `4.1 The Hirer shall pay ₹${n(s.rate)} per hire ${period} ("Hire Period"), payable in advance at the start of each Hire Period.`,
    cycle: `4.2 Each Hire Period is ${s.cycle} day${s.cycle > 1 ? "s" : ""}. A part Hire Period shall be charged as a full Hire Period.`,
    min: `5.1 The minimum hire is ${s.min} days from the hire start date.`,
    notice: `6.1 The Hirer shall give not less than ${s.notice} day${s.notice > 1 ? "s'" : "'s"} written notice of off-hire by email to the Owner. Hire charges continue until the end of the notice period.`,
    mob: `7.1 Mobilisation and demobilisation charges of ₹${n(s.mob)} in total apply to each delivery and collection.`,
    cap: cap ? `8.1 The hire rate includes up to ${cap} running hours per Hire Period as recorded on the equipment hour meter.` : "",
    ehr: cap ? `8.2 Running hours in excess of clause 8.1 are charged at ₹${n(s.ehr!)} per hour.` : "",
  };
  const text = [
    `HIRE AGREEMENT ${id}`,
    `*** SYNTHETIC SAMPLE DOCUMENT — generated for the Trana AI demo; not a real contract ***`,
    ``,
    `Owner: ${v.name}`,
    `Hirer: Sample Site — Tower & Data Hall Project (synthetic)`,
    `Equipment: ${s.label}, fleet tag ${s.id}`,
    `Hire start date: ${fmtDate(hireStart)}`,
    ``,
    `1. DEFINITIONS`,
    `1.1 "Equipment" means the item described above together with its accessories.`,
    ``,
    `4. HIRE CHARGES`,
    q.rate,
    q.cycle,
    ``,
    `5. MINIMUM HIRE`,
    q.min,
    ``,
    `6. OFF-HIRE`,
    q.notice,
    `6.2 The Equipment is deemed off-hired when it leaves the Hirer's site after valid notice.`,
    ``,
    `7. TRANSPORT`,
    q.mob,
    ...(cap ? [``, `8. RUNNING HOURS`, q.cap, q.ehr] : []),
    ``,
    `9. GENERAL`,
    `9.1 Invoices are issued monthly in arrears for hour charges and in advance for hire charges.`,
  ].join("\n");

  const f = (key: ContractField["key"], value: number, unit: string, clause: string, quote: string): ContractField => ({
    key, value, unit, clause, quote, confidence: 1, source: "seed", verified_quote: true,
  });
  const fields: ContractField[] = [
    f("rate_per_cycle", s.rate, "INR", "4.1", q.rate),
    f("cycle_days", s.cycle, "days", "4.2", q.cycle),
    f("min_hire_days", s.min, "days", "5.1", q.min),
    f("notice_days", s.notice, "days", "6.1", q.notice),
    f("mob_demob", s.mob, "INR", "7.1", q.mob),
  ];
  if (cap) {
    fields.push(f("hour_cap", cap, "hours/period", "8.1", q.cap));
    fields.push(f("extra_hour_rate", s.ehr!, "INR/hour", "8.2", q.ehr));
  }
  const c: Contract = {
    id, vendor_id: v.id, machine_id: s.id, title: `Hire Agreement ${id}`, doc_text: text, fields,
    extracted_by: "seed", extracted_at: iso(Date.now()), is_sample: true,
  };
  return c;
}

export function buildSeed(anchorMs = Date.now()): { [K in keyof Tables]?: Tables[K][] } {
  const anchor = iso(anchorMs);
  const A = (d: number) => addDays(anchorMs, d);
  const geo = sitePolygonAround(C_LAT, C_LON);

  const site: Site = {
    id: "site-1", name: "Sample Site — Tower & Data Hall (synthetic)", anchor, time_offset_ms: 0,
    show_sim: true, site_polygon: geo.site, is_sample: true,
  };

  const machines: Machine[] = [];
  const contracts: Contract[] = [];

  // DG-05's contract hour cap is derived so the seeded invoice has a known, checkable discrepancy.
  const dg05Spec = SPECS.find((s) => s.id === "DG-05")!;
  const periodFrom = istMidnight(ms(A(-30)));
  const periodTo = istMidnight(ms(A(-2)));

  for (const s of SPECS) {
    const v = VENDORS.find((x) => x.id === s.vendor)!;
    const hireStart = iso(istMidnight(ms(A(-s.hireAgo))) + 8 * 3_600_000);
    const m: Machine = {
      id: s.id, type: s.type, label: s.label, vendor_id: v.id, contract_id: `HA-${s.id.replace("-", "")}`,
      zone_id: s.zone, source: s.live ? "live_tag" : "simulated", on_hire_from: hireStart, hour_meter_base: s.meter,
    };
    if (s.live) m.tag_id = s.live;
    else {
      const lastWorked = s.offAgo != null ? A(-s.offAgo - 0.3) : s.idleDays != null ? A(-s.idleDays) : anchor;
      m.sim = { working: !!s.working, last_worked_at: lastWorked, hours_per_day: s.hpd };
      if (s.offAgo != null) {
        m.offhired_at = A(-s.offAgo);
        m.sim.left_site_at = A(-s.offAgo);
      }
    }
    machines.push(m);
    let cap = s.cap;
    if (s === dg05Spec) cap = Math.round(simHoursBetween(m, periodFrom, periodTo)) - 18;
    contracts.push(contractFor(s, v, hireStart, cap));
  }
  const M = (id: string) => machines.find((m) => m.id === id)!;
  const rateOf = (id: string) => SPECS.find((s) => s.id === id)!;

  // ---- schedule (sample programme export) ----
  const act = (
    row: number, id: string, name: string, zone: string, type: MachineType, qty: number,
    start: number, end: number, float: number, slip: number, assigned: string[],
  ): ScheduleActivity => ({
    id, name, zone_id: zone, equipment_type: type, qty, start: A(start), end: A(end), float_days: float,
    slip_days: slip, assigned, source_row: `programme.csv row ${row}`, is_sample: true, source: "seed",
  });
  const schedule: ScheduleActivity[] = [
    act(2, "ACT-104", "Level 2 duct insulation — Zone B", "zone-b", "scissor_lift", 1, -20, 1, 0, 1, ["SL-07"]),
    act(3, "ACT-105", "Level 2 ceiling grid — Zone B", "zone-b", "scissor_lift", 1, -25, 12, 0, 3, ["SL-03"]),
    act(4, "ACT-212", "Level 3 MEP rough-in — Zone C", "zone-c", "scissor_lift", 1, 2, 20, 1, 3, []),
    act(5, "ACT-140", "Level 4 ceilings — Zone B", "zone-b", "scissor_lift", 2, 46, 70, 4, 4, ["SL-03"]),
    act(6, "ACT-118", "Podium soffit patching — Zone A", "zone-a", "scissor_lift", 1, -30, 14, 0, 2, ["SL-01"]),
    act(7, "ACT-121", "Yard canopy fixings — Zone D", "zone-d", "scissor_lift", 1, -10, 9, 0, 2, ["SL-05"]),
    act(8, "ACT-090", "Facade bracket install — Zone A", "zone-a", "boom_lift", 1, -30, -9, 0, 0, ["BL-03"]),
    act(9, "ACT-131", "Atrium glazing — Zone C", "zone-c", "boom_lift", 1, 2, 25, 1, 2, ["BL-02"]),
    act(10, "ACT-132", "Tower facade sealant — Zone B", "zone-b", "boom_lift", 1, -15, 18, 0, 2, ["BL-01"]),
    act(11, "ACT-160", "Night pour support — Zone D", "zone-d", "lighting_tower", 1, 30, 34, 2, 5, []),
    act(12, "ACT-161", "Podium night works — Zone A", "zone-a", "lighting_tower", 1, -20, 10, 0, 2, ["LT-02"]),
    act(13, "ACT-170", "Basement dewatering — Zone B", "zone-b", "dg_set", 1, -58, 40, 0, 5, ["DG-05"]),
    act(14, "ACT-171", "Podium slab works power — Zone A", "zone-a", "dg_set", 2, -45, 30, 0, 5, ["DG-01", "DG-02"]),
    act(15, "ACT-172", "Data hall temporary power — Zone C", "zone-c", "dg_set", 1, -15, 35, 0, 5, ["DG-03"]),
    act(16, "ACT-180", "Blockwork chasing — Zone B", "zone-b", "compressor", 1, -27, -4, 0, 0, ["AC-01"]),
    act(17, "ACT-181", "Yard breaker works — Zone D", "zone-d", "compressor", 1, -12, 6, 0, 2, ["AC-02"]),
  ];

  // ---- invoices (sample) ----
  const line = (no: number, id: string | null, raw: string, desc: string, from: number, to: number, extra: Partial<InvoiceLine> = {}): InvoiceLine => {
    const days = Math.round((to - from) / DAY);
    const s = id ? rateOf(id) : null;
    const amount = s ? Math.round((s.rate / s.cycle) * days) : 26600;
    return { line_no: no, machine_id: id, raw_ref: raw, description: desc, billed_from: iso(from), billed_to: iso(to), billed_days: days, amount, ...extra };
  };
  const invText = (num: string, vendor: Vendor, lines: InvoiceLine[], issued: string) =>
    [
      `TAX INVOICE ${num}`,
      `*** SYNTHETIC SAMPLE DOCUMENT — not a real invoice ***`,
      `From: ${vendor.name}    To: Sample Site (synthetic)    Date: ${fmtDate(issued)}`,
      ``,
      `Line | Asset | Description | Period | Days | Hours | Meter | Amount`,
      ...lines.map(
        (l) =>
          `${l.line_no} | ${l.raw_ref} | ${l.description} | ${fmtDate(l.billed_from)}–${fmtDate(l.billed_to)} | ${l.billed_days} | ${l.billed_hours ?? "-"} | ${l.meter_start != null ? `${l.meter_start}→${l.meter_end}` : "-"} | ₹${n(l.amount)}`,
      ),
      ``,
      `Total: ₹${n(lines.reduce((a, l) => a + l.amount, 0))}`,
    ].join("\n");

  const pF = periodFrom;
  const pT = periodTo;
  const inv881Lines = [
    line(1, "SL-01", "SL-01", "Scissor lift 10 m — hire", pF, pT),
    line(2, "SL-02", "SL-02", "Scissor lift 12 m — hire", pF, istMidnight(ms(A(-4)))),
    line(3, "LT-01", "LT-01", "Lighting tower — daily hire", pF, pT),
  ];
  const dg05 = M("DG-05");
  const dg05Cap = contracts.find((c) => c.machine_id === "DG-05")!.fields.find((f) => f.key === "hour_cap")!.value!;
  const meterStart = Math.round(dg05.hour_meter_base + simHoursBetween(dg05, ms(dg05.on_hire_from), pF));
  const billedHours = dg05Cap + 46;
  const dg01 = M("DG-01");
  const dg01Hours = Math.round(simHoursBetween(dg01, pF, pT));
  const dg01Start = Math.round(dg01.hour_meter_base + simHoursBetween(dg01, ms(dg01.on_hire_from), pF));
  const inv902Lines = [
    line(1, "DG-05", "DG-05", "DG set 82.5 kVA — hire period", pF, pT, {
      billed_hours: billedHours, meter_start: meterStart, meter_end: meterStart + billedHours,
      amount: dg05Spec.rate + 46 * dg05Spec.ehr!,
    }),
    line(2, "DG-01", "DG-01", "DG set 125 kVA — hire period", pF, pT, {
      billed_hours: dg01Hours, meter_start: dg01Start, meter_end: dg01Start + dg01Hours, amount: 63000,
    }),
  ];
  const inv915Lines = [
    line(1, "SL-03", "SL-03", "Scissor lift 10 m — hire", pF, pT),
    line(2, "BL-01", "BL-01", "Boom lift 16 m — hire", pF, pT),
    line(3, null, "SL-11", "Scissor lift 10 m — hire", pF, pT),
  ];
  const vA = VENDORS[0], vB = VENDORS[1], vC = VENDORS[2];
  const issued = A(-1);
  const invoices: Invoice[] = [
    { id: "INV-881", number: "INV-881", vendor_id: "V-A", issued, lines: inv881Lines, doc_text: invText("INV-881", vA, inv881Lines, issued), is_sample: true, source: "seed" },
    { id: "INV-902", number: "INV-902", vendor_id: "V-C", issued, lines: inv902Lines, doc_text: invText("INV-902", vC, inv902Lines, issued), is_sample: true, source: "seed" },
    { id: "INV-915", number: "INV-915", vendor_id: "V-B", issued, lines: inv915Lines, doc_text: invText("INV-915", vB, inv915Lines, issued), is_sample: true, source: "seed" },
  ];

  const events = machines
    .filter((m) => m.sim?.left_site_at)
    .flatMap((m) => [
      { id: `ev-off-${m.id}`, machine_id: m.id, kind: "offhire" as const, at: addDays(m.sim!.left_site_at!, -0.1), data: { note: "Sample off-hire" } },
      { id: `ev-left-${m.id}`, machine_id: m.id, kind: "left_site" as const, at: m.sim!.left_site_at!, data: { note: "Sample GPS exit (simulated)" } },
    ]);

  // Demo accounts (change or remove for a real site).
  const now = iso(anchorMs);
  const users: User[] = [
    { id: "u-admin", email: "admin@trana.site", name: "Site Office (PM)", role: "admin", password_hash: hashPassword("trana-admin"), created_at: now },
    { id: "u-fm-b", email: "foreman.b@trana.site", name: "Foreman FM-01", role: "foreman", zone_id: "zone-b", password_hash: hashPassword("trana-foreman"), created_at: now },
    { id: "u-fm-a", email: "foreman.a@trana.site", name: "Foreman FM-02", role: "foreman", zone_id: "zone-a", password_hash: hashPassword("trana-foreman"), created_at: now },
  ];

  // Sample contracts are also documents, split into their numbered clauses.
  const documents: DocRecord[] = [];
  const clauses: DocClause[] = [];
  for (const c of contracts) {
    documents.push({ id: `doc-${c.id}`, title: c.title, kind: "contract", file_name: `${c.id}.txt`, uploaded_by: "seed", status: "ready", clause_count: 0, model: "seed", is_sample: true, machine_id: c.machine_id, created_at: now });
    let heading = "";
    for (const line of c.doc_text.split("\n")) {
      const h = /^(\d+)\.\s+([A-Z][A-Z\s-]+)$/.exec(line.trim());
      if (h) { heading = h[2].trim(); continue; }
      const m = /^(\d+\.\d+)\s+(.*)$/.exec(line.trim());
      if (!m) continue;
      const topic = /rate|pay/i.test(heading) ? "rates" : /minimum/i.test(heading) ? "minimum_hire" : /off-hire/i.test(heading) ? "notice" : /transport/i.test(heading) ? "transport" : /hours/i.test(heading) ? "running_hours" : "other";
      clauses.push({ id: `cl-${c.id}-${m[1]}`, doc_id: `doc-${c.id}`, doc_title: c.title, number: m[1], heading, text: line.trim(), page: 1, topic, machine_id: c.machine_id });
    }
    documents[documents.length - 1].clause_count = clauses.filter((x) => x.doc_id === `doc-${c.id}`).length;
  }

  return {
    sites: [site], zones: geo.zones, vendors: VENDORS, machines, contracts, schedule, invoices, events, users, documents, clauses,
  };
}

export const SAMPLE_SCHEDULE_HEADER = "row,activity_id,activity,zone,equipment_type,qty,start,finish,float_days,slip_days,assigned";
