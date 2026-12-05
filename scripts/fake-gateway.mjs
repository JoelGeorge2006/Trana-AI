#!/usr/bin/env node
/**
 * DEV ONLY: replays tag packets to /api/ingest exactly like the ESP32 gateway would,
 * but marks them gw:"DEV-SIM" so the dashboard labels them as simulated.
 * Usage: node scripts/fake-gateway.mjs [baseUrl] [token]
 *   then type: w (working) · i (idle) · b (off-hire button) · q (quit)
 */
import readline from "node:readline";
const base = process.argv[2] ?? "http://localhost:3000";
const token = process.argv[3] ?? "dev-gateway-token";
let seq = Math.floor(Date.now() / 1000) % 100000, wsec = 0, st = 0;
const send = async (btn = 0) => {
  const body = { id: "SL07", st, wsec, lat: 19.0670, lon: 72.8665, fix: 1, btn, seq: ++seq, bat: 87, rssi: -71, gw: "DEV-SIM" };
  const r = await fetch(`${base}/api/ingest`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  console.log(r.status, await r.text());
};
setInterval(() => { if (st) wsec += 5; send(); }, 5000);
readline.emitKeypressEvents(process.stdin);
process.stdin.setRawMode?.(true);
process.stdin.on("keypress", (_s, k) => {
  if (k.name === "w") { st = 1; send(); }
  if (k.name === "i") { st = 0; send(); }
  if (k.name === "b") send(1);
  if (k.name === "q" || (k.ctrl && k.name === "c")) process.exit(0);
});
console.log(`DEV-SIM gateway → ${base}. Keys: w=working i=idle b=button q=quit`);
