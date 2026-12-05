"use client";
/**
 * Animated relationship graph: machine ↔ contract ↔ zone ↔ schedule activity ↔ invoice ↔ vendor.
 * Physics settles the layout; a machine pulses when its status changes.
 */
import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Snapshot } from "./client";
import type { GNode, GLink, GraphApi, GNodeData } from "./GraphCanvas";

const GraphCanvas = dynamic(() => import("./GraphCanvas"), { ssr: false });

const FILL: Record<string, string> = { working: "#16a34a", idle: "#f2780c", red: "#dc2626", offhired: "#a1a1aa", no_signal: "#ffffff" };

function build(snap: Snapshot) {
  const nodes: GNodeData[] = [];
  const links: { source: string; target: string; kind: string }[] = [];
  const show = snap.site.show_sim;
  const ms = snap.machines.filter((m) => show || m.source === "live_tag");
  const ids = new Set(ms.map((m) => m.id));
  for (const z of snap.zones) nodes.push({ id: z.id, kind: "zone", label: z.name.split(" · ")[0], status: "neutral" });
  for (const v of snap.vendors) nodes.push({ id: v.id, kind: "vendor", label: v.name, status: "neutral" });
  for (const m of ms) {
    nodes.push({ id: m.id, kind: "machine", label: m.id, status: m.status, live: m.source === "live_tag" });
    links.push({ source: m.id, target: m.zone_id, kind: "in_zone" });
    nodes.push({ id: m.contract_id, kind: "contract", label: m.contract_id, status: "neutral" });
    links.push({ source: m.id, target: m.contract_id, kind: "contract" }, { source: m.contract_id, target: m.vendor_id, kind: "vendor" });
  }
  for (const a of snap.schedule) {
    if (new Date(a.end).getTime() < snap.site_now - 14 * 86400000) continue;
    const unfilled = a.assigned.length < a.qty && new Date(a.end).getTime() > snap.site_now;
    nodes.push({ id: a.id, kind: "activity", label: a.id, status: unfilled ? "unfilled" : "neutral" });
    links.push({ source: a.id, target: a.zone_id, kind: "in_zone" });
    for (const mid of a.assigned) if (ids.has(mid)) links.push({ source: mid, target: a.id, kind: "assigned" });
  }
  for (const d of snap.decisions) if (d.type === "move" && d.machine_id && ids.has(d.machine_id) && d.facts.activity) links.push({ source: d.machine_id, target: String(d.facts.activity), kind: "proposed" });
  for (const a of snap.audits) {
    if (!show && a.is_sample) continue;
    nodes.push({ id: a.invoice_id, kind: "invoice", label: a.number, status: a.disputed_total > 0 ? "red" : "neutral" });
    links.push({ source: a.invoice_id, target: a.vendor_id, kind: "vendor" });
    for (const l of a.lines) if (l.machine_id && ids.has(l.machine_id)) links.push({ source: a.invoice_id, target: l.machine_id, kind: "bills" });
  }
  const nodeIds = new Set(nodes.map((n) => n.id));
  return { nodes, links: links.filter((l) => nodeIds.has(l.source) && nodeIds.has(l.target)) };
}

function draw(n: GNode, ctx: CanvasRenderingContext2D, scale: number, sel: string | null, near: Set<string>) {
  const x = n.x ?? 0, y = n.y ?? 0;
  const dim = sel && n.id !== sel && !near.has(String(n.id));
  ctx.globalAlpha = dim ? 0.15 : 1;
  if (n.kind === "machine") {
    const fill = FILL[n.status] ?? "#a1a1aa";
    if ((n.status === "idle" || n.status === "red") && !dim) { ctx.shadowColor = fill; ctx.shadowBlur = 14; }
    if (n.pulseAt) {
      const t = (Date.now() - n.pulseAt) / 1600;
      if (t < 1) { ctx.beginPath(); ctx.arc(x, y, 6 + 18 * t, 0, Math.PI * 2); ctx.strokeStyle = fill; ctx.globalAlpha = 1 - t; ctx.lineWidth = 2 / scale; ctx.stroke(); ctx.globalAlpha = dim ? 0.15 : 1; }
    }
    ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill(); ctx.shadowBlur = 0;
    ctx.lineWidth = n.live ? 2.2 : 1; ctx.strokeStyle = n.live ? "#141414" : "rgba(0,0,0,.25)";
    if (n.status === "no_signal") ctx.setLineDash([2, 2]);
    ctx.stroke(); ctx.setLineDash([]);
    if (n.live) { ctx.beginPath(); ctx.arc(x, y, 9, 0, Math.PI * 2); ctx.strokeStyle = "#f7c11e"; ctx.lineWidth = 1.5; ctx.stroke(); }
  } else if (n.kind === "zone") {
    ctx.beginPath(); ctx.arc(x, y, 9, 0, Math.PI * 2); ctx.fillStyle = "#fff6d6"; ctx.fill(); ctx.strokeStyle = "#f7c11e"; ctx.lineWidth = 1.5; ctx.stroke();
  } else if (n.kind === "contract") {
    ctx.fillStyle = "#fff"; ctx.strokeStyle = "#141414"; ctx.lineWidth = 1; ctx.fillRect(x - 3.5, y - 4.5, 7, 9); ctx.strokeRect(x - 3.5, y - 4.5, 7, 9);
  } else if (n.kind === "invoice") {
    ctx.fillStyle = n.status === "red" ? "#dc2626" : "#d4d4d8"; ctx.beginPath(); ctx.roundRect(x - 6, y - 4, 12, 8, 2); ctx.fill();
  } else if (n.kind === "activity") {
    ctx.beginPath(); ctx.moveTo(x, y - 5); ctx.lineTo(x + 5, y); ctx.lineTo(x, y + 5); ctx.lineTo(x - 5, y); ctx.closePath();
    ctx.fillStyle = n.status === "unfilled" ? "#0ea5e9" : "#cbd5e1"; ctx.fill();
  } else {
    ctx.beginPath(); ctx.arc(x, y, 3.5, 0, Math.PI * 2); ctx.fillStyle = "#71717a"; ctx.fill();
  }
  if (n.kind === "machine" || n.kind === "zone" || scale > 1.7 || n.id === sel) {
    ctx.font = `${n.kind === "machine" ? 600 : 400} ${Math.max(10 / scale, 2.2)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.textAlign = "center"; ctx.textBaseline = "top"; ctx.fillStyle = n.kind === "zone" ? "#92400e" : "#141414";
    ctx.fillText(n.label, x, y + (n.kind === "zone" ? 11 : 9));
  }
  ctx.globalAlpha = 1;
}

export function ContextGraph({ snap, selected, onSelect, className }: { snap: Snapshot; selected: string | null; onSelect: (id: string) => void; className?: string }) {
  const wrap = useRef<HTMLDivElement>(null);
  const fg = useRef<GraphApi | undefined>(undefined);
  const fitted = useRef(false);
  const [size, setSize] = useState({ w: 600, h: 400 });
  const [cache] = useState(() => new Map<string, GNode>());
  const built = useMemo(() => build(snap), [snap]);
  const key = built.nodes.map((n) => n.id).join("|") + "#" + built.links.map((l) => `${l.source}>${l.target}`).join("|");

  useEffect(() => {
    if (!wrap.current) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(wrap.current);
    return () => ro.disconnect();
  }, []);

  // Stable node objects keep positions across refreshes.
  const data = useMemo(() => {
    const nodes = built.nodes.map((d) => { let n = cache.get(d.id); if (!n) { n = { ...d }; cache.set(d.id, n); } return n; });
    return { nodes, links: built.links.map((l) => ({ ...l })) as GLink[] };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, cache]);

  useEffect(() => {
    for (const d of built.nodes) {
      const n = cache.get(d.id);
      if (n && n.status !== d.status) { n.pulseAt = Date.now(); n.status = d.status; }
    }
  }, [built, cache]);

  const near = useMemo(() => {
    const s = new Set<string>();
    if (selected) for (const l of built.links) { if (l.source === selected) s.add(l.target); if (l.target === selected) s.add(l.source); }
    return s;
  }, [selected, built]);

  return (
    <div ref={wrap} className={className}>
      <GraphCanvas
        fgRef={fg}
        width={size.w}
        height={size.h}
        graphData={data}
        backgroundColor="rgba(0,0,0,0)"
        nodeLabel={(n: GNode) => `${n.kind}: ${n.label}`}
        nodeCanvasObject={(n: GNode, ctx: CanvasRenderingContext2D, scale: number) => draw(n, ctx, scale, selected, near)}
        nodePointerAreaPaint={(n: GNode, color: string, ctx: CanvasRenderingContext2D) => { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(n.x ?? 0, n.y ?? 0, 9, 0, Math.PI * 2); ctx.fill(); }}
        linkColor={(l: GLink) => (l.kind === "proposed" ? "#0ea5e9" : l.kind === "bills" ? "rgba(220,38,38,.35)" : "rgba(20,20,20,.14)")}
        linkLineDash={(l: GLink) => (l.kind === "proposed" ? [3, 2] : null)}
        onNodeClick={(n: GNode) => onSelect(String(n.id))}
        autoPauseRedraw={false}
        cooldownTicks={140}
        d3VelocityDecay={0.3}
        onEngineStop={() => { if (!fitted.current) { fitted.current = true; fg.current?.zoomToFit(500, 40); } }}
      />
    </div>
  );
}
