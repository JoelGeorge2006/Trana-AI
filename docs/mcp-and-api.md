# MCP server and HTTP API

[← Back to the README](../README.md)

## MCP server for Kaya Amber

`POST /api/mcp` · stateless Streamable HTTP · JSON-RPC 2.0 · protocol `2025-06-18` · server version 0.2.0.

Connect from Claude Code: `claude mcp add --transport http trana https://trana-ai-beige.vercel.app/api/mcp`. Every `tools/call` is stored in the `mcp_calls` table (caller, arguments, response, time) and shown in the MCP console on `/chat`: that is the audit log for approvals too.

Every tool returns `{ data, confidence, needs_review, citations, generated_at, site_time }`.

| Tool | Purpose |
|---|---|
| `get_foreman_recommendations` | Foreman inputs, extracted data points, matched signed clauses and the recommendation for each |
| `get_actions` | Ranked queue: off-hire, move, invoice dispute and review items with ₹ savings ranges |
| `get_machine` | One machine: status, zone, foreman logs, recommendations and cited contract terms |
| `audit_invoice` | Line-by-line invoice check against exits, hour-meter photos and hour caps, with a dispute draft |
| `find_idle_equipment` | Is an idle machine of the same type free elsewhere on site, before a new rental is raised? |
| `search_clauses` | Keyword and synonym search across uploaded contracts and specifications, with citations |
| `explain` | Every step behind one decision: confidence breakdown, contract terms and quote verification, foreman inputs, rupee arithmetic, models with recent latency and cost |
| `approve_action` | **Only tool that writes.** Approve or dismiss one open decision. Needs `Authorization: Bearer <MCP_WRITE_TOKEN>` and `approver_role` (a role id such as `PM-01`). Off when the token is not set |

```bash
curl -s -X POST https://<app>/api/mcp \
  -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

`POST /api/amber` runs a scripted Amber client (a real MCP client from the official SDK) against this server. The calls appear in the MCP console on `/chat`.


---

## HTTP API reference

**Auth column:** *Session* = signed-in user (cookie or Bearer). *Admin* = signed-in project manager. *Gateway* = `GATEWAY_TOKENS` secret. *PIN* = admin session or `ADMIN_PIN`.

| Method | Path | Auth | Purpose |
|---|---|---|---|
| `POST` | `/api/auth/login` | – | Email + password → session cookie and token |
| `POST` | `/api/auth/logout` | – | Clear the session cookie |
| `GET` | `/api/auth/me` | Session | Current user |
| `POST` | `/api/foreman/ingest` | Session | Foreman report: `text`, `lang`, `client_id`, optional `image_b64` + `image_kind` (`form_scan` or `photo`), `qr_machine_id`, `related_client_id`, `form` |
| `POST` | `/api/foreman/photo` | Session | Photo for a known machine: `{ machine_id, data_url, scanned_qr? }` |
| `POST` | `/api/companion/ask` · `/api/companion/translate` | Session | Spoken question to the agent; text translation |
| `POST` | `/api/lora` | Gateway | One LoRa line or an array: `{ line, rssi?, snr? }` |
| `GET` | `/api/state` | – | Snapshot for the website: machines, actions, audits, recommendations, logs. Also the container health check |
| `POST` | `/api/chat` | Admin | Gemini agent with MCP tools: `{ messages: [{ role, text }] }` |
| `POST` | `/api/mcp` | – | MCP server (see section 11) |
| `POST` | `/api/amber` | Admin | Run the scripted Amber MCP client |
| `GET` · `POST` | `/api/kaya` | Session / Admin | Status of (session), or sync to (admin), the Kaya API pipeline |
| `POST` | `/api/recommendations/act` | Session | Proceed with a recommendation (draft notice, hold, move request) |
| `GET` · `POST` · `DELETE` | `/api/documents` | Session / Admin | List and search clauses; upload (admin); delete (admin) |
| `POST` | `/api/documents/analyze` | Admin | Feed a document's clauses and foreman logs to Gemini |
| `GET` · `POST` | `/api/issues` | Session | List or create foreman issues |
| `POST` | `/api/issues/{id}` | Admin | Resolve an issue |
| `GET` · `POST` | `/api/voice-logs` | Session | List logs, or upload audio for transcription |
| `GET` | `/api/voice-logs/{id}` | Session | One log |
| `GET` | `/api/blobs/{id}` | Session | Stored audio or photo |
| `GET` · `POST` | `/api/emails/{id}` | PIN | Read, edit, approve or discard a draft |
| `POST` | `/api/decisions` | PIN | Off-hire, dispute, approve, dismiss, credit |
| `POST` | `/api/admin` | PIN | Clock shift, reset, resume runs |
| `GET` | `/api/cron` | `CRON_SECRET` | Resume pending agent runs (Vercel Cron, daily 03:00 UTC) |

