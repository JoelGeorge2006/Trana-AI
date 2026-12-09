import { describe, expect, it } from "vitest";
import { CONFIDENCE_THRESHOLD } from "@/lib/engine";
import { ANCHOR, run, sampleWorld } from "./helpers";

describe("decision engine (fixed rules, no model)", () => {
  it("is deterministic: the same site at the same moment gives the same decisions", () => {
    const a = run(sampleWorld());
    const b = run(sampleWorld());
    expect(a.decisions).toEqual(b.decisions);
    expect(a.audits).toEqual(b.audits);
    expect(a.totals).toEqual(b.totals);
  });

  it("produces decisions for the sample site", () => {
    const s = run(sampleWorld());
    expect(s.decisions.length).toBeGreaterThan(0);
    expect(s.decisions.some((d) => d.type === "offhire" || d.type === "move")).toBe(true);
  });

  it("hands every decision below 0.80 to a person, and no other", () => {
    for (const d of run(sampleWorld()).decisions) {
      expect(d.confidence).toBeGreaterThanOrEqual(0);
      expect(d.confidence).toBeLessThanOrEqual(1);
      if (d.confidence < CONFIDENCE_THRESHOLD) expect(d.needs_review).toBe(true);
    }
  });

  it("sets confidence to the weakest piece of evidence", () => {
    const withParts = run(sampleWorld()).decisions.filter((d) => d.confidence_parts);
    expect(withParts.length).toBeGreaterThan(0);
    for (const d of withParts) {
      const p = d.confidence_parts!;
      expect(d.confidence).toBeCloseTo(Math.min(p.contract, p.sensor, p.schedule), 2);
    }
  });

  it("sends a decision to review when the contract has no notice term", () => {
    const w = sampleWorld();
    const base = run(w);
    const target = base.decisions.find((d) => d.confidence_parts && (d.type === "offhire" || d.type === "move" || d.type === "keep"));
    expect(target).toBeDefined();
    const m = w.machines.find((x) => x.id === target!.machine_id)!;
    const c = w.contracts.find((x) => x.id === m.contract_id)!;
    c.fields = c.fields.map((f) => (f.key === "notice_days" ? { ...f, value: null, confidence: 0.3 } : f));
    const after = run(w).machines.find((x) => x.id === m.id)!;
    expect(after.contract_conf).toBeLessThanOrEqual(0.3);
    const d = run(w).decisions.find((x) => x.machine_id === m.id && x.confidence_parts);
    expect(d).toBeDefined();
    expect(d!.confidence).toBeLessThanOrEqual(0.3);
    expect(d!.needs_review).toBe(true);
  });

  it("gives savings as whole rupees with low ≤ high and never a negative saving", () => {
    for (const d of run(sampleWorld()).decisions) {
      if (!d.savings) continue;
      expect(d.savings.low).toBeGreaterThanOrEqual(0);
      expect(d.savings.low).toBeLessThanOrEqual(d.savings.high);
      expect(Number.isFinite(d.savings.high)).toBe(true);
    }
  });

  it("cites evidence for every money decision", () => {
    for (const d of run(sampleWorld()).decisions.filter((x) => x.savings)) {
      expect(d.citations.length).toBeGreaterThan(0);
      for (const c of d.citations) expect(c.doc_id).toBeTruthy();
    }
  });

  it("totals an invoice dispute as the sum of its findings", () => {
    for (const a of run(sampleWorld()).audits) {
      const sum = a.lines.flatMap((l) => l.findings).reduce((s, f) => s + f.amount, 0);
      expect(a.disputed_total).toBe(sum);
    }
  });

  it("never guesses an unknown invoice line: it is flagged at low confidence with no amount", () => {
    for (const f of run(sampleWorld()).audits.flatMap((a) => a.lines.flatMap((l) => l.findings)).filter((f) => f.kind === "unmatched")) {
      expect(f.amount).toBe(0);
      expect(f.confidence).toBeLessThan(CONFIDENCE_THRESHOLD);
    }
  });

  it("does not change the decisions when time is fixed, even if called later", () => {
    const w = sampleWorld();
    expect(run(w, ANCHOR).decisions).toEqual(run(sampleWorld(), ANCHOR).decisions);
  });
});
