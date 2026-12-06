import { after } from "next/server";
import { executeRun, ingestPacket, resumeRuns } from "@/lib/actions";
import { bad, requirePin } from "@/lib/auth";
import { sitePolygonAround } from "@/lib/seed";
import { getStore } from "@/lib/store";

export const maxDuration = 120;

/**
 * Admin ops (PIN):
 *  verify · time_offset {days} · reset {keep_live?} · recenter {lat, lon} · resume · show_sim {value}
 *  devsim {tag, st, btn?, lat?, lon?, wsec?} — DEV-SIM packets, labelled as such everywhere in the UI.
 */
export async function POST(req: Request) {
  const deny = requirePin(req);
  if (deny) return deny;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const store = getStore();
  switch (b.op) {
    case "verify":
      return Response.json({ ok: true, store: store.kind });
    case "time_offset": {
      const days = Number(b.days ?? 0);
      if (!Number.isFinite(days) || Math.abs(days) > 120) return bad("days must be within ±120");
      await store.update("sites", "site-1", { time_offset_ms: Math.round(days * 86_400_000) });
      return Response.json({ ok: true });
    }
    case "show_sim":
      await store.update("sites", "site-1", { show_sim: !!b.value });
      return Response.json({ ok: true });
    case "reset":
      await store.reset(Date.now(), b.keep_live !== false);
      return Response.json({ ok: true });
    case "recenter": {
      const lat = Number(b.lat), lon = Number(b.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return bad("lat, lon required");
      const g = sitePolygonAround(lat, lon);
      await store.update("sites", "site-1", { site_polygon: g.site });
      for (const z of g.zones) await store.upsert("zones", z);
      return Response.json({ ok: true });
    }
    case "resume":
      return Response.json({ resumed: await resumeRuns(10) });
    case "devsim": {
      const tag = String(b.tag ?? "");
      const ts = await store.get("tag_state", tag === "SL07" ? "SL-07" : "DG-02");
      const seq = (ts?.last_seq ?? 0) + 1;
      const r = await ingestPacket({
        id: tag, st: Number(b.st ?? 0), btn: Number(b.btn ?? 0), seq, wsec: b.wsec != null ? Number(b.wsec) : undefined,
        lat: b.lat != null ? Number(b.lat) : undefined, lon: b.lon != null ? Number(b.lon) : undefined, fix: b.lat != null ? 1 : 0,
        bat: 90, rssi: -70, gw: "DEV-SIM",
      }, "DEV-SIM");
      if (r.run_id) after(() => executeRun(r.run_id!));
      return Response.json(r);
    }
    default:
      return bad("unknown op");
  }
}
