# Deployment guide

This guide targets a production deployment with a hosted Supabase project, a real SMS gateway, a
real TTS provider, a real telephony provider, and Redis for the BullMQ worker.

## 1. Preflight checklist

- [ ] Supabase project created and migrations applied.
- [ ] `NODE_ENV=production`.
- [ ] Real providers configured: `SMS_PROVIDER=generic`, `TTS_PROVIDER=azure` (or `generic`),
      `TELEPHONY_PROVIDER=twilio` (or `generic`).
- [ ] Webhook secrets are long random values; provider auth tokens are set correctly.
- [ ] `SMS_ALLOW_UNSIGNED=false`.
- [ ] `QUEUE_DRIVER=bullmq` with a reachable Redis instance.
- [ ] `TELEPHONY_RATE_PER_MINUTE` matches your provider contract (not `0`).
- [ ] `PUBLIC_API_URL`, `NEXT_PUBLIC_API_URL`, `WEB_APP_URL`, and `CORS_ORIGINS` use the final HTTPS
      origins, with no trailing slash on API URLs.
- [ ] Supabase Auth Site URL and redirect URLs point at the web app.
- [ ] A production administrator exists and the seed script will not be run.

Production startup calls `assertProductionSafety()`. The API refuses to boot with mock providers,
an inline queue, placeholder webhook secrets, or missing Supabase credentials.

## 2. Supabase

1. Create a project and copy the project URL, anon key, and service-role key.
2. Apply `supabase/migrations/0001_init.sql` and then
   `supabase/migrations/0002_transactions_and_analytics.sql` in the SQL editor, or use
   `supabase db push`.
3. Confirm the private `call-audio` storage bucket exists and the RLS policies from the migration
   are present.
4. In Authentication settings, set the Site URL to `WEB_APP_URL` and add
   `${WEB_APP_URL}/login` as an allowed redirect URL. Configure email delivery before inviting
   users.
5. Create the first administrator. Sign up through Supabase Auth (or invite a user), then promote
   the profile in the SQL editor:

   ```sql
   insert into public.profiles (id, email, full_name, role)
   select id, email, coalesce(raw_user_meta_data->>'full_name', 'Administrator'), 'admin'
   from auth.users
   where email = 'admin@your-domain.com'
   on conflict (id) do update
     set role = 'admin',
         full_name = excluded.full_name,
         email = excluded.email;
   ```

Do not expose the service-role key to the web app or browser.

## 3. Providers

### SMS gateway (generic adapter)

The platform consumes inbound SMS through a signed JSON webhook. Your gateway (or a forwarding
automation) must:

1. POST to `https://api.your-domain.com/api/webhooks/sms/inbound`.
2. Send a JSON body with a stable message id, sender, recipient, text, and timestamp.
3. Compute `x-sms-signature` as hex HMAC-SHA256 over `${x-sms-timestamp}.${rawBody}`, using
   `SMS_WEBHOOK_SECRET`.
4. Keep the raw body unchanged. Signature verification uses the exact bytes received.

Only numbers on the **SMS Gateway → Sender allowlist** can trigger calls. Unknown senders are stored
as rejected commands, never called.

### Azure TTS

Set:

```dotenv
TTS_PROVIDER=azure
TTS_PROVIDER_API_KEY=<speech-key>
TTS_PROVIDER_REGION=<region>
TTS_OUTPUT_FORMAT=riff-8khz-16bit-mono-pcm
```

The adapter maps `bn-BD-female` to `bn-BD-NabanitaNeural`, `bn-BD-male` to `bn-BD-PradeepNeural`,
`en-US-female` to `en-US-JennyNeural`, and `en-US-male` to `en-US-GuyNeural`. Only PCM WAV is
accepted. Use **Voice Settings** to generate a preview before placing real calls.

### Twilio telephony

Set:

```dotenv
TELEPHONY_PROVIDER=twilio
TELEPHONY_ACCOUNT_SID=AC...
TELEPHONY_API_KEY=<twilio-auth-token>
TELEPHONY_FROM_NUMBER=+1...
TELEPHONY_WEBHOOK_SECRET=<twilio-auth-token>
```

- `TELEPHONY_API_KEY` is the Twilio auth token; it is used for the REST API.
- `TELEPHONY_WEBHOOK_SECRET` is also the Twilio auth token. It verifies the
  `x-twilio-signature` header and signs TwiML audio tokens.
- The service sends its own `Url` (signed TwiML audio route) and `StatusCallback` with the call
  request id, so you do not need to configure per-call webhooks in Twilio.
- Twilio signature verification reconstructs the URL from `PUBLIC_API_URL + originalUrl`. Your
  reverse proxy must preserve the path and query string exactly and must not rewrite the request
  body.
- Ensure your Twilio account/geo permissions allow outbound calls to Bangladesh and that the from
  number is permitted for your account.
- The TwiML route checks the signed `call`/`token` pair, validates the call status, and serves a
  short-lived signed audio URL. Generated audio is never public.

### Generic CPaaS telephony

Set `TELEPHONY_PROVIDER=generic`, `TELEPHONY_API_URL`, `TELEPHONY_API_KEY`,
`TELEPHONY_FROM_NUMBER`, and `TELEPHONY_WEBHOOK_SECRET`. The provider must implement the contract in
[docs/ENVIRONMENT.md](ENVIRONMENT.md) and send HMAC-signed status webhooks.

## 4. Billing rate

Set `TELEPHONY_RATE_PER_MINUTE` and `TELEPHONY_CURRENCY` from your actual provider contract. This
value drives estimates, wallet holds, and final charges. When it is `0`, the UI displays “Rate not
configured” and no funds are held or charged.

Fund wallets through **Wallet → Add Credit** (manual ledger credit) or by extending the platform
with a payment gateway. Manual credits are not card charges.

## 5. Environment and secrets

Create `.env` on the deployment host from `.env.example` and fill in production values. Every
variable is documented in [docs/ENVIRONMENT.md](ENVIRONMENT.md).

Use your platform's secret manager for `SUPABASE_SERVICE_ROLE_KEY`, provider keys, and webhook
secrets. Do not bake `.env` into the web image; `NEXT_PUBLIC_*` values are compiled into the Next.js
bundle at build time, so rebuild the web image when they change.

Important production values:

```dotenv
NODE_ENV=production
PUBLIC_API_URL=https://api.your-domain.com
NEXT_PUBLIC_API_URL=https://api.your-domain.com
WEB_APP_URL=https://app.your-domain.com
CORS_ORIGINS=https://app.your-domain.com
SMS_ALLOW_UNSIGNED=false
QUEUE_DRIVER=bullmq
REDIS_URL=redis://redis:6379
```

## 6. Docker Compose deployment

`docker-compose.yml` builds and runs:

- `redis` with persistent storage,
- `api` on port `4000`,
- `worker` using the same API image with the worker entrypoint,
- `web` on port `3000`.

Build and start:

```bash
cp .env.example .env
# edit .env with production values
docker compose up -d --build
```

Check status and logs:

```bash
docker compose ps
docker compose logs -f api worker
```

Scale the worker independently:

```bash
docker compose up -d --scale worker=3
```

Recreate after changing environment or code:

```bash
docker compose up -d --build --force-recreate
```

Do not run the seed script against production. Create the administrator through Supabase Auth and
the SQL shown above.

## 7. Reverse proxy and TLS

Terminate TLS at a reverse proxy or managed load balancer and route:

- `https://app.your-domain.com` → web container port `3000`
- `https://api.your-domain.com` → API container port `4000`

Example Nginx location for the API:

```nginx
location / {
    proxy_pass http://127.0.0.1:4000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    client_max_body_size 2m;
}
```

Requirements:

- Preserve the original path and query string for webhook signature checks.
- Do not buffer/transform webhook bodies.
- Keep `PUBLIC_API_URL` aligned with the external API origin.
- Force HTTPS in production and restrict `CORS_ORIGINS` to the dashboard origin.

## 8. Bare-metal or PaaS deployment

If not using Docker:

1. Install Node.js 20+, Redis, and a process manager (systemd, PM2, or your PaaS).
2. Run `npm ci`, `npm run build`.
3. Run the API: `node apps/api/dist/index.js`.
4. Run one or more workers: `node apps/api/dist/workers/callWorker.js`.
5. Run the web app: `node apps/web/.next/standalone/apps/web/server.js` after copying
   `.next/static` and `public` as the Dockerfile does, or use `npm run start -w @voicebridge/web`.
6. Inject environment variables through the process manager or secret manager.

The API and worker must share the same database, Redis, provider credentials, and storage bucket.

## 9. Post-deploy verification

1. Open `https://api.your-domain.com/api/health`; expect `status: "ok"` and all providers configured.
2. Sign in to the dashboard with the production administrator.
3. Confirm **Telephony Settings** shows the real provider, caller ID, and a configured rate.
4. Confirm **SMS Gateway** shows signature verification enabled and the correct webhook URL.
5. Use **Voice Settings → Generate preview** to verify real TTS audio.
6. Place a test call to a consenting internal number, then verify the call record, audio, events,
   and wallet settlement.
7. Send a signed test SMS from the allowlisted sender and confirm the call is created once.
8. Send `STOP`, confirm the number is blocked, and then try another call; it must be rejected.
9. Resend the same webhook payload and confirm it is acknowledged as a duplicate with no new call.

## 10. Operations

- **Migrations**: apply before deploying API changes that depend on new schema. Keep migrations
  ordered and idempotent where possible.
- **Worker**: a call stays `queued` until a worker processes it. Monitor queue depth and worker logs.
- **Database**: enable Supabase backups and point-in-time recovery for production. The wallet ledger
  and consent records are audit-critical.
- **Storage**: generated audio lives under `{user_id}/{call_id}/` in the private bucket. Define a
  retention policy if storage growth matters; database rows may be deleted separately.
- **Monitoring**: alert on `/api/health` degradation, 5xx responses, webhook signature failures,
  queue growth, and calls stuck in `processing`.
- **Secrets rotation**: rotate provider keys and webhook secrets with a coordinated redeploy; update
  the SMS gateway and telephony provider configurations at the same time.
- **Scaling**: the API is stateless apart from Redis and Supabase; scale API and workers
  horizontally. Keep worker concurrency within provider rate limits.
- **Consent**: never edit or delete consent records to bypass checks. Investigate consent incidents
  through `consent_records` and `audit_logs`.
