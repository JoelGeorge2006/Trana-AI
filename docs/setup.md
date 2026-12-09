# Setup and deployment

[← Back to the README](../README.md)

## Quick start

**Requirements:** Node.js 20.9 or later, npm, and a Google Gemini API key (free from [Google AI Studio](https://aistudio.google.com/apikey)).

```bash
git clone https://github.com/JoelGeorge2006/Trana-AI.git
cd Trana-AI
npm install
cp .env.example .env.local      # set GEMINI_API_KEY at minimum
npm run dev
```

| What | Where |
|---|---|
| Project manager website | <http://localhost:3000> |
| Foreman app (web version) | <http://localhost:3000/app> |
| MCP server (for Kaya Amber) | `POST http://localhost:3000/api/mcp` |
| Submission notes | <http://localhost:3000/about> |

**Or with Docker Compose** (Docker Engine 24+):

```bash
cp .env.example .env.local      # set GEMINI_API_KEY (and Supabase keys to keep data)
docker compose up --build       # http://localhost:3000
```

**Demo accounts** (sample site, created on the first request):

| Role | Email | Password | Used on |
|---|---|---|---|
| Project manager (admin) | `admin@trana.site` | `trana-admin` | Website |
| Foreman, Zone B | `foreman.b@trana.site` | `trana-foreman` | Phone app |
| Foreman, Zone A | `foreman.a@trana.site` | `trana-foreman` | Phone app |

> **No database is necessary for a first run.** Without Supabase keys the server uses an in-memory store. The data resets when the server restarts. Use Supabase for anything that must persist (see [Deployment](#deployment)).

**Android app** (foreman phone, USB debugging on):

```bash
export JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home
export ANDROID_HOME=/opt/homebrew/share/android-commandlinetools
npm run mobile:build      # voice models (first time, ~200 MB) → web bundle → Capacitor sync → debug APK
npm run mobile:install    # adb reverse tcp:3000, install, launch
```

The APK (about 165 MB: it contains the 137 MB IndicConformer model, for 64-bit ARM phones) is written to `android/app/build/outputs/apk/debug/app-debug.apk`. The models are downloaded once by [`scripts/fetch-voice-models.sh`](../scripts/fetch-voice-models.sh), pinned and checked by SHA-256, and are not stored in Git. Step-by-step device setup and the demo script are in [`RUN.md`](../RUN.md).


---

## Environment variables and API keys

Set them in `.env.local` for local work, or in the Vercel project settings for production. Template: [`.env.example`](../.env.example).

| Variable | Required | Description |
|---|:---:|---|
| `GEMINI_API_KEY` | **Yes** | Google Gemini key. `GOOGLE_API_KEY` also works. Without a key the server uses fixed rules only, and replies say "rules-only" |
| `SESSION_SECRET` | **Production** | Secret that signs the session tokens (32 or more random characters). `AUTH_SECRET` also works. In development a fixed dev secret is used |
| `SUPABASE_URL` | Production | Supabase project URL (server side) |
| `SUPABASE_SERVICE_ROLE_KEY` | Production | Supabase service-role (secret) key, server side only. **If it is empty, the server uses the in-memory store** |
| `NEXT_PUBLIC_SUPABASE_URL` | Optional | Supabase URL for browser Realtime |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Optional | Supabase publishable key for browser Realtime (or `NEXT_PUBLIC_SUPABASE_ANON_KEY`) |
| `GATEWAY_TOKENS` | With LoRa | Comma-separated `ID:secret` pairs, for example `GW-01:long-random-secret`. The LoRa bridge sends the secret as a Bearer token. Dev default: `GW-01:dev-gateway-token` |
| `CRON_SECRET` | Production | Protects `/api/cron` (Vercel Cron sends it automatically) |
| `KAYA_API_URL` | No | Kaya API base URL. Default `https://api.kaya.ai/v1` |
| `KAYA_API_KEY` | No | Kaya API key. If it is empty, the Kaya pipeline runs in placeholder mode and logs what it would send |
| `RESEND_API_KEY` | No | Send approved vendor emails through Resend. If it is empty, approved emails are marked "approved" and can be downloaded |
| `EMAIL_FROM` | With Resend | Verified sender, for example `Trana AI <offhire@your-domain.com>` |
| `DEMO_INBOX` | No | Send all outgoing mail to this address (sample vendors use `.example` addresses) |
| `ADMIN_PIN` | No | Fallback PIN for older headless callers. Signed-in admins do not need it |
| `PUBLIC_BASE_URL` | No | Public URL that the scripted Amber MCP client connects to. Default: the request origin |
| `MCP_WRITE_TOKEN` | No | Turns on the MCP `approve_action` tool, the only tool that writes. Callers send `Authorization: Bearer <token>`. Empty = read-only MCP server |
| `SHOW_DEMO_ACCOUNTS` | No | `1` shows the demo logins on the sign-in page in production |

Android build variable: `VITE_TRANA_SERVER` sets the default server address in the APK (default `http://localhost:3000`). The foreman can also change it on the sign-in screen.


---

## Deployment

| Target | Summary |
|---|---|
| **Vercel + Supabase** (recommended) | Vercel runs the website, API and MCP server. Supabase stores the data |
| **Docker Compose** (any host) | [`Dockerfile`](../Dockerfile) (multi-stage, Node 22 Alpine, Next.js standalone output, health check on `/api/state`) and [`docker-compose.yml`](../docker-compose.yml). Run `docker compose up --build -d` |
| **Any Node host** | `npm run build && npm start` with the same environment variables |

### Vercel + Supabase, step by step

1. **Supabase:** create a project. In **SQL Editor**, run [`supabase/schema.sql`](../supabase/schema.sql) once. It creates the 24 tables, Row Level Security policies and the Realtime publication.
2. Copy the **service role (secret) key** from **Project Settings → API**.
3. **Vercel:** **Add New → Project** → import this repository (branch `main`). Framework: Next.js. No build changes.
4. Add the environment variables: `GEMINI_API_KEY`, `SESSION_SECRET`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `GATEWAY_TOKENS`, `CRON_SECRET`.
5. **Deploy.** Open `https://<app>.vercel.app/login`. The first request seeds the sample site into Supabase.
6. **Change the demo passwords** before you share the link.
7. **Phone app:** on the sign-in screen tap **Server** and enter `https://<app>.vercel.app`, or build the APK with it:

   ```bash
   VITE_TRANA_SERVER=https://<app>.vercel.app npm run mobile:build
   ```

8. **Kaya Amber:** give Kaya the MCP endpoint `https://<app>.vercel.app/api/mcp`.
9. **LoRa base station:** run the bridge on the PM laptop with `TRANA_SERVER=https://<app>.vercel.app`.
10. **QR stickers:** print them from **Admin → QR stickers for the machines** after deploying, so they hold the live address.

> **3D model:** `public/models/scissor-lift.glb` is not in the repository (Sketchfab Standard licence). Without it, the scissor-lift 3D view is skipped and the rest of the page works. The generator model (CC BY 4.0) is included.

> **Uploads on Vercel:** request bodies are limited to about 4.5 MB. The phone resizes photos to 1600 px JPEG, and the server rejects images over about 3 MB.

