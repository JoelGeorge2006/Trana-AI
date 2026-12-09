# Testing and repository map

[← Back to the README](../README.md)

## Testing and verification

There is no automated test suite yet. These checks were run on the final build.

| Check | Command | Result |
|---|---|---|
| Type check | `npx tsc --noEmit` | Pass |
| Lint | `npm run lint` | Pass (0 errors) |
| Production build | `npx next build` | Pass |
| Login, page guard, MCP, chat | Production server (`npm start`) with `curl` | Login 200; `/` redirects to `/login` without a session; MCP lists 6 tools; chat answers with clause citations |
| Multi-machine Hindi report | `POST /api/foreman/ingest` with the demo sentence | 6 recommendations (DG-02, SL-07 and the Zone B machines), each citing a hire-agreement clause; Hindi reply that asks for a photo |
| Form scan | `POST /api/foreman/ingest` with a log-sheet image | Date, machine, hour meter, status and remarks extracted |
| LoRa | `echo "TR1|…" \| node scripts/lora-bridge.mjs -` | Saved, recommendation returned; missing token → 401 |
| Conversation flow | Web app with a scripted recogniser (Playwright) | Wake → Hindi prompt → 3 joined sentences → recap + photo question → "haan" → photo → confirmation |
| Android APK | Installed on a phone over USB | Sign-in, camera and photo upload work; the spoken wake phrase needs a person speaking to the phone |

Quick API checks against any running server:

```bash
# MCP tools
curl -s -X POST http://localhost:3000/api/mcp -H 'content-type: application/json' \
  -H 'accept: application/json, text/event-stream' -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'

# Foreman report (demo account)
TOKEN=$(curl -s -X POST http://localhost:3000/api/auth/login -H 'content-type: application/json' \
  -d '{"email":"foreman.b@trana.site","password":"trana-foreman"}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).token')
curl -s -X POST http://localhost:3000/api/foreman/ingest -H "authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' -d '{"text":"SL-07 teen din se idle hai","lang":"hi-IN"}'
```


---

## Repository map

```text
Trana-AI/
├── src/
│   ├── app/                      # Next.js pages and API routes
│   │   ├── page.tsx              # Overview
│   │   ├── chat/ analytics/ documents/ mail/ admin/ about/ login/
│   │   ├── app/                  # foreman app (web version)
│   │   └── api/                  # auth, foreman, lora, mcp, chat, documents, issues, …
│   ├── components/
│   │   ├── trana/                # project manager website
│   │   ├── companion/            # foreman app: Companion.tsx, CompanionAuth.tsx, platform layer
│   │   └── ui/                   # shadcn / Radix primitives
│   ├── lib/
│   │   ├── foreman.ts            # foreman report pipeline (multi-machine)
│   │   ├── llm.ts                # Gemini calls, schemas, chat agent
│   │   ├── engine.ts             # decision engine and rupee rules
│   │   ├── mcp.ts                # MCP tools
│   │   ├── lora.ts               # LoRa line parser
│   │   ├── documents.ts clauses.ts
│   │   ├── store.ts seed.ts      # Supabase / memory store, sample site
│   │   ├── session.ts password.ts auth.ts
│   │   └── kaya.ts               # Kaya API pipeline
│   └── proxy.ts                  # page guard (session)
├── mobile/                       # Vite entry + native platform layer for the APK
├── android/                      # Capacitor Android project
├── scripts/lora-bridge.mjs       # PM laptop: LoRa receiver → /api/lora
├── docs/LORA.md                  # LoRa wiring, protocol and reference firmware
├── supabase/schema.sql           # 24 tables, RLS, Realtime
├── public/                       # logo, icons, 3D model, service worker
├── .env.example                  # all environment variables
├── Dockerfile  docker-compose.yml  # container build and run
├── vercel.json                   # daily cron
└── RUN.md                        # device setup and demo script
```

