# Security and privacy

[← Back to the README](../README.md)

## Security and privacy

- **Passwords** are hashed with scrypt and a random salt, and checked in constant time.
- **Sessions** are HMAC-SHA256 signed tokens, valid for 14 days. The website uses an `HttpOnly`, `SameSite=Lax` cookie (`Secure` in production). The phone sends the token as a Bearer header. In production the server refuses to sign sessions without `SESSION_SECRET`.
- **Website pages** are protected by `src/proxy.ts`: only a valid admin session reaches them; others go to `/login`.
- **Foreman reports** need a signed-in user. A foreman's identity and zone come from the token, not from the request body.
- **LoRa reports** need a gateway secret, and the foreman ID in the line must exist.
- **Photos and audio** are served only to signed-in users.
- **Supabase:** Row Level Security is on for all tables. The server writes with the service-role key. The browser key can read only the tables needed for Realtime; `users` and `blobs` are server-only.
- **Secrets:** `.env*` files and the LoRa queue file are in `.gitignore`.
- **Open endpoints (by design, review before production):** `/api/mcp` and `/api/state` need no sign-in, so that Kaya's agent can call the MCP server and the container health check works. Put them behind a token or IP allow-list for real sites. All other API routes need a session, an admin session, a gateway secret or `CRON_SECRET`.
- **Gemini free tier:** see the note in [External services](architecture.md#external-services).

