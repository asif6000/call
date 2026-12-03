# Deploying AVA to cPanel (Option A: API on cPanel, database stays Supabase)

This keeps the existing PostgreSQL/Supabase database (SQL) untouched and only
moves the API server onto cPanel. The mobile app then connects to your domain
from any network.

## 0. Prerequisites on your cPanel account

- **Setup Node.js App** must exist under Software in cPanel. If it does not,
  this host cannot run the API — get a VPS (the repo ships a `docker-compose.yml`).
- Node.js **20 or newer** available in the Node.js selector.
- A domain/subdomain with an SSL certificate (Let's Encrypt via cPanel).
- A Supabase project (free tier is fine) — unchanged by this process.

## 1. Upload the code

1. cPanel -> File Manager -> `public_html` (or a subdomain folder) -> upload the
   zipped `apps/api` folder contents. Keep the folder layout:
   `package.json`, `tsconfig.json`, `src/`, ...
2. In cPanel Terminal (or via SSH), from that folder:
   ```bash
   npm install --omit=dev
   npm run build          # outputs dist/index.js
   ```

## 2. Create the Node.js app

cPanel -> Setup Node.js App -> Create:

| Field | Value |
|---|---|
| Node version | 20.x (or newest available) |
| Application mode | Production |
| Application root | the folder you uploaded `apps/api` into |
| Application URL | your domain (e.g. `api.yourdomain.com`) |
| Application startup file | `dist/index.js` |
| Environment variables | see table below |

Add each environment variable in the Node.js App form (cPanel exposes them as
`process.env.*`):

| Variable | Value |
|---|---|
| `NODE_ENV` | `production` |
| `SUPABASE_URL` | your Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | service role key |
| `OPENAI_API_KEY` | your OpenAI key (for Realtime voice) |
| `TELEPHONY_PROVIDER` | `mock` (dev) or `twilio` / `generic` |
| `TTS_PROVIDER` | `mock` (dev) or `azure` / `generic` |
| `QUEUE_DRIVER` | `inline` (required on cPanel — no persistent worker) |
| `ALLOW_INLINE_QUEUE_PRODUCTION` | `true` |
| `TICK_SECRET` | a long random string (used by the cron job below) |
| `APP_ENCRYPTION_KEY` | 32+ char secret for encrypting stored provider keys |
| `WEBHOOK_BASE_URL` | `https://your-domain` |
| `CORS_ORIGIN` | `https://your-domain` (or your web dashboard URL) |
| `PORT` | leave blank — Passenger injects it |

Click **Restart**. The app should come up on your domain. Verify:
`https://your-domain/api/health` returns `{"status":"ok"}`.

## 3. Campaigns need a cron job (no persistent worker)

Because cPanel cannot keep a BullMQ worker running, set up a cron job that pings
the protected tick endpoint every minute:

cPanel -> Cron Jobs -> Add New Cron Job:

```
* * * * * curl -fsS -X POST -H "x-tick-secret: YOUR_TICK_SECRET" https://your-domain/api/internal/tick >/dev/null 2>&1
```

The endpoint runs `runCampaignTick()` (promotes pending calls, dispatches, marks
completed) and returns `{ ok: true, ... }`.

## 4. Telephony / webhook URLs

Point your telephony provider at your domain:

- Status callback / recording callback: `https://your-domain/api/webhooks/telephony`
- Media stream (if supported): `wss://your-domain/media-stream` — **requires** the
  host to allow WebSocket proxying. Many shared hosts do not; if it fails, scripted
  (non-realtime) calls still work.

## 5. Mobile app

Set the API URL to your domain and rebuild the APK (see `apps/mobile/eas.json`):

```json
"preview": {
  "distribution": "internal",
  "android": { "buildType": "apk" },
  "env": { "EXPO_PUBLIC_API_URL": "https://your-domain" }
}
```

Then:
```bash
cd apps/mobile
eas build -p android --profile preview
```

Install the resulting APK on your phone — it now connects from any network.

## 6. Web dashboard (optional)

The Next.js dashboard (`apps/web`) needs Node.js server rendering. It can run as
a second Node.js App on the same cPanel account (different subdomain), or you
can keep using it locally. If you host it, set its `NEXT_PUBLIC_API_URL` to
`https://your-domain`.

## 7. Limitations on shared cPanel

- OpenAI Realtime media streaming requires WebSocket passthrough — not guaranteed
  on shared hosting. Scripted TTS calls work regardless.
- File storage for recordings uses the API's local disk unless you configure
  Supabase Storage. On cPanel, store recordings in Supabase Storage.
- Inline queue processes calls inside the API process; if the app restarts
  ( Passenger restarts on idle ), in-flight calls are lost. Keep the app "always
  on" via a cron ping every minute (the tick above also serves this purpose).

## Troubleshooting

- `npm ci` / `npm install` fails on cPanel -> make sure Node version is 20+ and
  `python3`/`make` are available for native deps (usually not needed here).
- `PORT already in use` -> clear the PORT env var; Passenger sets it.
- API returns 502 -> check Application Logs in Setup Node.js App; usually a
  missing env var or a crash in `dist/index.js`.
- Campaigns never start -> verify the cron job fires and `TICK_SECRET` matches.
- Mobile app shows "Loading dashboard..." forever -> `EXPO_PUBLIC_API_URL` must be
  the public HTTPS domain, not `localhost`. Rebuild the APK after changing it.
