#!/usr/bin/env node
/**
 * Trana LoRa bridge — runs on the project manager's laptop at the site office.
 *
 *   foreman phone ──BLE──▶ LoRa sender ~~radio~~▶ LoRa receiver ──USB serial──▶ this script ──HTTPS──▶ /api/lora
 *
 * The receiver prints each packet it gets as one line on the serial port, for example:
 *   TR1|k3x9a|u-fm-b|hi-IN|SL-07|S|SL-07 kal se band hai
 * Extra text before "TR1|" is ignored, and "RSSI:-71" or "SNR:7.5" anywhere on the line is read.
 *
 * Usage (no npm packages needed; macOS or Linux):
 *   TRANA_SERVER=https://your-app.vercel.app GATEWAY_TOKEN=<secret> node scripts/lora-bridge.mjs /dev/cu.usbserial-0001 [baud]
 *   echo "TR1|t1|u-fm-b|hi-IN|SL-07|S|SL-07 band hai" | TRANA_SERVER=http://localhost:3000 GATEWAY_TOKEN=dev-gateway-token node scripts/lora-bridge.mjs -
 *
 * GATEWAY_TOKEN is the secret part of GATEWAY_TOKENS on the server ("GW-01:<secret>").
 * When the server answers, the script writes "ACK|<client_id>" back to the receiver.
 * If the receiver firmware sends that over LoRa, the phone marks the report as received.
 * Lines that cannot be posted (office internet down) are kept in lora-queue.jsonl and retried.
 */
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import readline from "node:readline";

const [, , port = "-", baudArg = "115200"] = process.argv;
const SERVER = (process.env.TRANA_SERVER ?? "http://localhost:3000").replace(/\/+$/, "");
const TOKEN = process.env.GATEWAY_TOKEN ?? "dev-gateway-token";
const QUEUE = new URL("./lora-queue.jsonl", import.meta.url);

let out = null; // write stream back to the receiver
let input;
if (port === "-") {
  input = process.stdin;
} else {
  try {
    execFileSync("stty", [process.platform === "darwin" ? "-f" : "-F", port, baudArg, "raw", "-echo", "-hupcl"]);
  } catch (e) {
    console.error(`Could not set ${port} to ${baudArg} baud: ${e.message}`);
    process.exit(1);
  }
  input = fs.createReadStream(port);
  out = fs.createWriteStream(port);
  input.on("error", (e) => { console.error("Serial error:", e.message); process.exit(1); });
}

const pending = fs.existsSync(QUEUE) ? fs.readFileSync(QUEUE, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
const saveQueue = () => fs.writeFileSync(QUEUE, pending.map((p) => JSON.stringify(p)).join("\n") + (pending.length ? "\n" : ""));

async function post(items) {
  const r = await fetch(`${SERVER}/api/lora`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify(items),
  });
  if (r.status === 401) throw Object.assign(new Error("Server rejected GATEWAY_TOKEN (401)."), { fatal: true });
  if (!r.ok) throw new Error(`Server error ${r.status}`);
  return r.json();
}

let busy = false;
async function flush() {
  if (busy || !pending.length) return;
  busy = true;
  const batch = pending.slice(0, 50);
  try {
    const res = await post(batch);
    pending.splice(0, batch.length);
    saveQueue();
    res.forEach((r, i) => {
      const tag = r.ok ? (r.duplicate ? "duplicate" : "saved") : `rejected: ${r.error}`;
      console.log(`${new Date().toLocaleTimeString()}  ${tag}  ${batch[i].line}`);
      if (r.ok && r.recommendation) console.log(`            → ${r.recommendation}`);
      if (r.ack && out) out.write(`ACK|${r.ack}\n`);
    });
  } catch (e) {
    console.error(`Not sent (${e.message}). ${pending.length} line(s) kept; retrying.`);
    if (e.fatal) process.exit(1);
  } finally {
    busy = false;
  }
}

readline.createInterface({ input }).on("line", (raw) => {
  const line = raw.trim();
  if (!line.includes("TR1|")) { if (line) console.log(`(ignored) ${line}`); return; }
  const rssi = Number(/RSSI[:=\s]*(-?\d+)/i.exec(line)?.[1]);
  const snr = Number(/SNR[:=\s]*(-?\d+(?:\.\d+)?)/i.exec(line)?.[1]);
  // Cut off trailing "RSSI:..." text the receiver may print after the packet.
  const packet = line.slice(line.indexOf("TR1|")).replace(/\s*(RSSI|SNR)[:=].*$/i, "");
  pending.push({ line: packet, ...(Number.isFinite(rssi) ? { rssi } : {}), ...(Number.isFinite(snr) ? { snr } : {}) });
  saveQueue();
  void flush();
}).on("close", () => { if (port === "-") void flush(); });

setInterval(flush, 15000);
console.log(`Trana LoRa bridge: ${port === "-" ? "stdin" : `${port} @ ${baudArg}`} → ${SERVER}/api/lora (${pending.length} queued)`);
