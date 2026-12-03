# VoiceBridge

VoiceBridge is a consent-gated SMS-to-AI voice calling platform for Bangladesh. An allowlisted
sender texts `CALL <recipient> <message>` (or an authorized dashboard user requests a call), and
the platform places one outbound AI voice call in Bangla or English, records the call, and bills
the workspace wallet.

## What it does

### AVA AI Calling Agent (realtime speech-to-speech)

On top of the one-way voice-call platform, the repo now includes the AVA realtime
Bangla calling engine (see [docs/AVA-IMPLEMENTATION-PLAN.md](docs/AVA-IMPLEMENTATION-PLAN.md)):

- **AI Agents** (name, Bangla greeting, voice, style, FAQs, knowledge base, max call
  duration) and **campaigns** dispatched by a BullMQ scheduler that enforces calling
  hours (Asia/Dhaka), concurrency, retry/backoff, consent and Do-Not-Call rules.
- **Realtime speech-to-speech**: telephony media streams are bridged over websocket to
  the OpenAI Realtime API (server-side credentials only). The agent speaks natural
  conversational Bangla, handles interruptions via server VAD, never invents business
  facts, identifies itself as AI, and ends calls on request.
- **Per-call outputs**: role-tagged transcript, Bangla AI summary, outcome, customer
  interest, follow-ups, and usage/cost rows in `usage_logs` (telephony, AI voice,
  transcription, recording storage) with configurable rates — unpriced usage is
  surfaced, never guessed.
- **Dashboard**: Live Calls monitor, Recordings (private storage, signed expiring
  playback, audited access/deletion), Analytics (answer rate, success rate, duration,
  cost by category, campaign progress).

Database migrations to apply: `supabase/migrations/0001_init.sql` → `0004_ava_voice_engine.sql`.
New environment variables are documented in [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md)
(`VOICE_PROVIDER`, `OPENAI_API_KEY`, `VOICE_MEDIA_STREAM_SECRET`, cost rates).

- Parses inbound SMS commands: `CALL <bd-mobile> <message>`, `STOP`, or invalid/ignored text.
- Enforces a sender allowlist, an hourly SMS rate limit, recipient consent, and a global Do Not
  Call list before any call can be queued.
- Generates an AI voice script with a mandatory Bangla AI disclosure:
  `আপনাকে একটি স্বয়ংক্রিয় AI ভয়েস কল করা হয়েছে।`
- Stores generated PCM WAV audio in a private Supabase Storage bucket and serves an authorized,
  signed TwiML audio URL for Twilio or an audio URL for a generic CPaaS.
- Reserves wallet funds when a call is created, then settles the exact duration charge on
  completion or refunds the reserve on failure/cancellation.
- Provides a full dashboard: calls, SMS commands, contacts/consent, blocked numbers, wallets,
  transactions, voice previews, provider settings, and system settings.

## Safety guarantees

- No unsolicited calling. A call requires an active authorized sender, documented consent, and a
  recipient that is not blocked.
- No caller-ID spoofing. The outbound caller ID is fixed to the configured provider number.
- Production refuses mock SMS/TTS/telephony providers and inline queues. See
  `assertProductionSafety()` in `apps/api/src/config.ts`.
- Service-role keys stay on the API/worker. The browser only receives the Supabase anon key and an
  authenticated user's JWT.
- Webhooks are verified with HMAC-SHA256 (SMS and generic telephony) or Twilio request signatures.
  Provider events are deduplicated by provider event ID.
- If a rate is not configured (`TELEPHONY_RATE_PER_MINUTE=0`), the UI shows “Rate not configured”
  and the platform does not invent a price.

## Repository layout

```
apps/api                 Express + TypeScript API, worker, providers, queue
apps/web                 Next.js 15 dashboard (React 19, Tailwind)
packages/shared          Phone/SMS parsing, statuses, disclosure, estimates
supabase/migrations      Schema, RLS, storage, atomic wallet and call RPCs
docker-compose.yml       API + worker + web + Redis deployment
docs/                    Deployment and environment reference
```

## Quick start

Prerequisites: Node.js 20+, a Supabase project, and either Redis or `QUEUE_DRIVER=inline` for
local development.

1. Install dependencies.

   ```bash
   npm install
   ```

2. Create the environment file.

   ```bash
   cp .env.example .env
   ```

   Fill in `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and
   `SUPABASE_SERVICE_ROLE_KEY`. See [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md) for every variable.

3. Apply the database migrations to Supabase, in order:

   - `supabase/migrations/0001_init.sql`
   - `supabase/migrations/0002_transactions_and_analytics.sql`

   Either paste them into the Supabase SQL editor or use the Supabase CLI:

   ```bash
   supabase db push
   ```

   This creates the tables, RLS policies, triggers, wallet RPCs, and the private `call-audio`
   storage bucket.

4. Seed development data.

   ```bash
   npm run seed
   ```

   The seed script creates or updates the admin auth user, promotes the profile to `admin`, adds an
   initial wallet credit, an authorized sender, and a development recipient with recorded consent.
   It refuses to run with `NODE_ENV=production`.

5. Start everything.

   ```bash
   npm run dev
   ```

   This builds the shared package, then starts the API on `http://localhost:4000`, the BullMQ
   worker, and the web dashboard on `http://localhost:3000`.

6. Sign in with `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`, then walk through the dashboard.

### Mock mode

The example environment defaults to mock SMS, mock TTS, and mock telephony. This lets you exercise
the complete flow locally without spending money or calling real phones:

- Inbound SMS: use the signed webhook contract in **SMS Gateway**; the mock provider accepts
  unsigned requests only when `SMS_ALLOW_UNSIGNED=true` and `NODE_ENV` is not `production`.
- TTS: mock audio is an audible two-tone placeholder, never real speech.
- Telephony: the mock provider creates a call log, and the development simulator in
  **Telephony Settings** moves it to ringing/answered/completed.

Mock providers are rejected in production.

## SMS command syntax

The parser is deliberately strict. Only these forms act:

```
CALL 01912345678 আপনার অর্ডার নিশ্চিত হয়েছে
STOP
STOP 01912345678
```

- Recipient numbers must be Bangladesh mobile numbers (`013`–`019`), in local (`01…`), `880…`, or
  `+880…` form. Bangla and Arabic-Indic digits are normalized.
- `CALLME`, natural-language requests, and any other text are stored and marked `INVALID`; they never
  place a call.
- `STOP` opts the number out and adds it to the global Do Not Call list.
- Duplicate provider message IDs are acknowledged once; a duplicate SMS never creates a second call.

## Billing model

1. The call estimate is based on the script length, the configured characters-per-second, a setup
   allowance, and `TELEPHONY_RATE_PER_MINUTE`.
2. The estimate is reserved from the wallet atomically when the call request is created.
3. On `completed`, the reserve is released and the actual duration cost is charged.
4. On failure, cancellation, busy, no answer, or queue failure, the reserve is released.
5. All operations are idempotent (`call:<id>:reserve|release|charge`) and visible in the ledger.

Manual wallet credits are recorded for auditing; there is no payment gateway integration.

## Useful scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Build shared, then run API + worker + web |
| `npm run dev:api` | API only |
| `npm run dev:worker` | Worker only |
| `npm run dev:web` | Web only |
| `npm run build` | Build shared, API, and web |
| `npm run typecheck` | Typecheck all workspaces |
| `npm test` | Build shared, then run API unit tests |
| `npm run seed` | Seed development admin, wallet, sender, recipient |
| `npm run e2e:dev` | Signed SMS -> worker -> simulated call lifecycle |

### End-to-end check

With the API and worker running, and after seeding:

```bash
npm run e2e:dev
```

The script signs in as the seeded admin, sends a signed inbound SMS webhook, waits for the worker
to generate audio and create the provider call, sends simulated `answered`/`completed` events
through the admin simulator, verifies the call events, and confirms a duplicate webhook does not
create a second call. It requires `SEED_*` credentials and mock telephony in development.

## Main API routes

| Route | Purpose |
| --- | --- |
| `GET /api/health` | Provider, queue, and Redis status |
| `GET /api/me` | Profile, role, wallet |
| `GET /api/dashboard` | Scoped stats, charts, recent activity |
| `GET/POST /api/calls` | List and create calls |
| `GET /api/calls/:id` | Call detail, events, audio, SMS |
| `POST /api/calls/:id/cancel` | Cancel a non-terminal call |
| `GET /api/sms-commands` | SMS records with call/audio status |
| `GET /api/contacts` and consent routes | Contacts and consent changes |
| `GET/POST /api/wallet`, `/api/wallet/transactions` | Wallet and ledger |
| `GET /api/voices`, `POST /api/voice/preview` | Voice catalog and preview audio |
| `GET /api/senders` | Authorized sender allowlist |
| `GET /api/blocked-numbers` | Global Do Not Call list |
| `GET/PUT /api/settings` | System settings and provider health |
| `POST /api/webhooks/sms/inbound` | Signed inbound SMS gateway webhook |
| `POST /api/webhooks/telephony/:provider` | Signed telephony status callback |
| `GET/POST /api/webhooks/telephony/twilio/voice` | Signed TwiML audio route |
| `POST /api/dev/telephony/simulate` | Admin-only mock call lifecycle simulator |

Dashboard users authenticate with Supabase; the web app sends the Supabase access token as a Bearer
token to the API. The API validates the token and scopes data by the user unless the profile is an
administrator.

## Deployment

Dockerfiles are included for the API (also used by the worker) and the web app. A
`docker-compose.yml` runs Redis, the API, the worker, and the web app. See
[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for Supabase, provider, TLS, migrations, and scaling
instructions, and [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md) for the complete environment reference.

## Notes

- Only Bangladesh mobile recipients are supported.
- The mock TTS provider produces a placeholder tone, not speech. Use Azure or another configured
  TTS provider for real Bangla/English audio.
- The system does not record call audio; it stores the generated outbound AI audio.
- Consent records are append-only in normal operation. Do not delete them to bypass policy checks.

## Mobile app (Expo / React Native)

`apps/mobile` is a lean Expo client for the AVA dashboard: sign in with the same
Supabase account, view dashboard stats, monitor live calls, browse call history,
and sign out. It talks to the same REST API with JWT auth — no separate backend.

### Run it on your phone

1. Configure `apps/mobile/.env` (copy from `apps/mobile/.env.example`):
   - `EXPO_PUBLIC_SUPABASE_URL` / `EXPO_PUBLIC_SUPABASE_ANON_KEY` — same values as
     `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` in the root `.env`.
   - `EXPO_PUBLIC_API_URL` — on a physical phone use your computer's LAN IP, e.g.
     `http://192.168.1.5:4000` (localhost will not reach your machine from the phone).
2. Make sure the API is running (`npm run dev:api`) and that Windows Firewall allows
   inbound connections on port 4000 for your local network.
3. Start the app:
   ```bash
   cd apps/mobile
   npm install
   npx expo start
   ```
4. Scan the QR code with the **Expo Go** app on your phone.

The mobile workspace is intentionally **outside** npm workspaces (root `package.json`
lists only `apps/api`, `apps/web`, `packages/*`) so Metro resolves its own dependency
tree cleanly; `npx expo-doctor` passes 20/20.
