# Trana AI v2 — Redesign Spec

Interview date: 6 Dec 2026. Supersedes the UI parts of `trana-ai-mvp-spec.md`; the engine, MCP server and hardware contract stay.

## 1. Goals
- A real product feel: login, then a dark-glass operations app (Marisync reference).
- No side drawers. Every module lives inline on its page.
- Foreman voice logs (audio + transcript + translation) and issue reports flow from the phone app to the website.
- Every recommendation cites document clauses. No invented data.

## 2. Accounts and login
- **Accounts:** email + password, roles `admin` (site office / PM) and `foreman` (phone app, with a zone).
- **Storage:** Trana's own store (Supabase Postgres in production, memory locally). Passwords hashed with scrypt; session in a signed, HTTP-only cookie (HMAC, `AUTH_SECRET`).
  - *Deviation from interview:* the interview chose Supabase Auth. No Supabase project exists yet, so it could not be tested. App-managed accounts behave the same for users and can move to Supabase Auth later.
- **Seeded demo accounts** for judges, shown on the login page in development only.
- **Login page:** Poieto layout. Blurred artwork as page background, a light card with the artwork crop on the left and a serif headline + email/password on the right. Artwork comes from one constant (`BRAND_ART`); the user will supply a new image that replaces the halftone everywhere.
- **Phone app:** foreman signs in with the same account; this replaces the PIN on the phone.

## 3. Navigation (pill tabs, glass)
`Overview · Chat · Analytics · Documents · Mail`. Admin tools move to the profile menu (top right).

## 4. Pages
### Overview (live, "now")
- **Header row:** title + subtitle centred (Marisync), pill tabs, profile menu.
- **Left glass card — Selected machine:** id, type, zone, vendor, status pill, hours today, idle days, day rate, next need.
- **Centre — Machine status grid:** a tile per machine (id + type code), green/amber/red/grey. Priority issues glow. Click selects.
- **Right column — Operations overview:** rent per day, lost on idle (ticking), saved (verified), can still save; utilisation ring.
- **Bottom left — Hours per machine:** working vs idle hours chart (14 days), for the fleet or the selected machine.
- **Bottom middle — Action queue:** priority foreman issues first, then off-hire / move / dispute / check. One-click actions inline.
- **Bottom right — Evidence for the selected machine:** clauses, photo audit, latest voice logs — inline, not a drawer.

### Chat (MCP agent)
- Gemini agent that calls Trana's MCP tools (`get_actions`, `get_machine`, `audit_invoice`, `find_idle_equipment`) and a new `search_clauses` tool.
- Gives rental decisions: off-hire / keep / move, which hire period or invoice to accept, pay or dispute.
- Every recommendation cites clause + page. If no clause supports it, it says so.
- Shows each tool call and its JSON (collapsible) under the answer. Labelled "Amber-compatible: Kaya's Amber can call the same MCP endpoint".
- Voice input (orb) and text input.

### Analytics (trends) — sub-tabs `Trends · Graph`
- **Trends:** idle cost per day and savings (by zone, vendor); invoice accuracy (overbilled, disputed, recovered per vendor); voice and issue activity per zone/machine over time.
- **Graph:** Obsidian-style, click to expand. Site → zones → machines → log types → audio log list with player, transcript and translation. Selecting a zone lists all logs in that zone, classified by type; selecting a machine lists that machine's logs.
- Log types: status question, off-hire confirmation, issue report, spec mismatch, voice note.

### Documents
- Upload PDF/text contracts, spec sheets, invoices. Gemini splits them into numbered clauses with page refs; the clauses are stored and searchable.
- List of documents and their clauses with search. Chat and the engine cite these clauses.

### Mail
- Outbox + approvals: drafts, sent, failed. Off-hire notices, disputes, vendor complaints. Body, attachments, evidence, trigger.

## 5. Foreman issue / spec-mismatch reports (phone → website)
- **Phone:** "Report issue" with type (wrong spec / damage / not working / other), voice note (recorded audio), optional photo.
- **Server effects:**
  - Highest priority in the action queue.
  - Holds off-hire suggestions and flags the machine's invoice lines for review while open.
  - Gemini drafts a vendor complaint citing the contract spec clause; the PM approves in Mail.
  - Push notification to the PM (phone app in PM mode; website badge).

## 6. Voice logs (phone)
- **Quick questions:** live on-screen recognition stays for asking Trana (text log saved, no audio).
- **Logs and reports:** recorded as audio. Gemini returns the Hindi transcript, the English translation and the log type. Android cannot record and live-transcribe from the mic at once, which is why logs are recorded first and transcribed afterwards.
- **Stored per log:** audio, transcript, translation, type, machine, zone, foreman, time.

## 7. AI provider
- **Gemini only** (free tier; `GEMINI_API_KEY`). Claude code paths are replaced.
- **Free-tier caveats:** Google may use free-tier prompts to improve its products, and the rate limits are low. Both are stated in the README.
- Every call logs the model, tokens, time and estimated cost.

## 8. Visual system
- **Theme:** dark navy/charcoal glass (Marisync). Layered translucent panels, blur, inner highlights, pill tabs with glass rendering. Accent: logo saffron. Status: green / amber / red / grey.
- **Fonts** (from the user's guide: max two families): Inter for UI; a serif (EB Garamond) only for login and page headlines.
- **Motion:** Emil rules (ease-out, under 300 ms, transform/opacity, reduced-motion fallback).

## 9. Out of scope
Vendor inbox, real Kaya credentials, Google sign-in.
