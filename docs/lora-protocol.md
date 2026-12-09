# LoRa link and line protocol

[← Back to the README](../README.md)

## LoRa link

The LoRa link lets a foreman report from a site with no mobile network. Full guide with wiring, settings and reference firmware: **[`docs/LORA.md`](LORA.md)**.

```mermaid
flowchart LR
    P["📱 Foreman phone<br/>Trana app"] -- "Bluetooth LE<br/>Nordic UART or HM-10" --> S["LoRa sender"]
    S -- "LoRa radio<br/>one line ≤ 200 bytes" --> R["LoRa receiver"]
    R -- "USB serial 115200" --> L["PM laptop<br/>scripts/lora-bridge.mjs"]
    L -- "HTTPS + Bearer token" --> A["/api/lora"]
    L -. "ACK|client_id" .-> R
    R -. "ACK by LoRa" .-> S
    S -. "BLE notify" .-> P
```

| Part | What it must do |
|---|---|
| LoRa sender | Expose a BLE serial service (Nordic UART `6e400001-…` or HM-10 `ffe0`/`ffe1`). Join bytes until `\n`, then transmit the line. Optionally pass `ACK|…` lines back to the phone |
| LoRa receiver | Print each packet as one line on USB serial at 115200 baud. `RSSI:` and `SNR:` on the same line are stored. Optionally transmit `ACK|…` lines it reads from serial |
| PM laptop | `TRANA_SERVER=https://<app> GATEWAY_TOKEN=<secret> node scripts/lora-bridge.mjs /dev/cu.usbserial-0001` |

- Only text goes by radio. Photos and scanned forms wait on the phone.
- If the office internet is down, the bridge keeps lines in `scripts/lora-queue.jsonl` and retries every 15 s.
- The reference firmware in `docs/LORA.md` uses 866 MHz (licence-free in India), spreading factor 9 and sync word `0x54`. Use the same settings on both boards.


---

## LoRa line protocol

One report is one line of UTF-8 text, at most **200 bytes**:

```
TR1|<client_id>|<foreman_id>|<lang>|<machine_id or ->|<kind>|<text>
TR1|k3x9a|u-fm-b|hi-IN|SL-07|S|SL-07 kal se band hai
```

| Field | Example | Notes |
|---|---|---|
| Prefix | `TR1` | Protocol version 1. Text before `TR1|` on the line is ignored |
| `client_id` | `k3x9a` | Made by the phone. The server drops duplicates (LoRa and internet) |
| `foreman_id` | `u-fm-b` | User ID of the signed-in foreman. Unknown IDs are rejected |
| `lang` | `hi-IN` | BCP-47 language of the text |
| `machine_id` | `SL-07` or `-` | Found by the phone in the spoken text |
| `kind` | `S` | `N` note · `S` stopped working · `M` wrong specification · `D` damage · `O` ready to off-hire · `H` hour-meter reading |
| `text` | `SL-07 kal se band hai` | Cut to fit 200 bytes; `|` and new lines are replaced by spaces |

Parser: [`src/lib/lora.ts`](../src/lib/lora.ts). The server runs the same Gemini pipeline on LoRa reports as on app reports, with `channel: "lora"`.

