# Environment reference

Copy `.env.example` to `.env` at the repository root. The API reads the root `.env`; the web app
reads `NEXT_PUBLIC_*` variables at build time and at runtime.

Never commit real secrets. The service-role key, provider keys, and webhook secrets must only exist
on the API/worker hosts.

## Core

| Variable | Required | Default | Notes |
| --- | --- | --- | --- |
| `NODE_ENV` | Yes | `development` | `development`, `test`, or `production`. Production enforces real providers. |
| `WEB_APP_URL` | Yes | `http://localhost:3000` | Public dashboard URL used in links and emails. |
| `PUBLIC_API_URL` | Yes | `http://localhost:4000` | Public HTTPS API origin used to build webhook/TwiML URLs. Must match what providers call. |
| `NEXT_PUBLIC_API_URL` | Yes (web) | `http://localhost:4000` | Browser-facing API origin baked into the Next.js build. |
| `API_PORT` | No | `4000` | API listen port. |
| `CORS_ORIGINS` | Yes | `http://localhost:3000` | Comma-separated allowed browser origins. |
| `LOG_LEVEL` | No | `info` | Pino log level. |

## Supabase

| Variable | Required | Default | Notes |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | — | Supabase project URL. Used by API and web. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Yes | — | Public anon key. Used by the web client and the e2e script. |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes | — | Server-only. Bypasses RLS; never expose to the browser. |
| `DATABASE_URL` | No | — | Only for external migration tooling; the app uses the Supabase client. |
| `SUPABASE_AUDIO_BUCKET` | No | `call-audio` | Private storage bucket created by the migration. |
| `SUPABASE_AUDIO_SIGNED_URL_TTL_SECONDS` | No | `3600` | Signed audio URL lifetime. |

## SMS gateway

| Variable | Required | Default | Notes |
| --- | --- | --- | --- |
| `SMS_PROVIDER` | Yes | `mock` | `generic` in production, `mock` for local development only. |
| `SMS_PROVIDER_NAME` | No | provider value | Label shown in the UI. |
| `SMS_PROVIDER_API_URL` | No | — | Reserved for outbound/provider-specific use. |
| `SMS_PROVIDER_API_KEY` | No | — | Reserved for provider-specific use. |
| `SMS_WEBHOOK_SECRET` | Yes (generic) | — | HMAC-SHA256 secret for inbound webhooks. Change the placeholder in production. |
| `SMS_ALLOW_UNSIGNED` | No | `false` | Accept unsigned mock webhooks. Only honored with the mock provider outside production. |
| `SMS_RATE_LIMIT_PER_HOUR` | No | `10` | Maximum accepted commands per sender per hour. |

Inbound contract:

```
POST /api/webhooks/sms/inbound
x-sms-timestamp: <seconds or milliseconds>
x-sms-signature: <hex HMAC-SHA256 of `${timestamp}.${rawBody}`>

{ "id": "...", "from": "+8801...", "to": "+8801...", "text": "CALL ...", "timestamp": "..." }
```

Field aliases such as `message_id`, `sender`, `message`, and `received_at` are accepted. The raw
request body is used for signature verification, so a proxy must not rewrite it.

## Text-to-speech

| Variable | Required | Default | Notes |
| --- | --- | --- | --- |
| `TTS_PROVIDER` | Yes | `mock` | `azure`, `generic`, or `mock`. Mock is development only. |
| `TTS_PROVIDER_API_KEY` | Yes (real) | — | Azure Speech key or generic provider key. |
| `TTS_PROVIDER_API_URL` | No | — | Override Azure endpoint or generic TTS endpoint. |
| `TTS_PROVIDER_REGION` | Yes (Azure) | — | Azure Speech region, e.g. `southeastasia`. |
| `TTS_OUTPUT_FORMAT` | No | `riff-8khz-16bit-mono-pcm` | Must produce PCM WAV; the API validates the WAV header. |
| `TTS_MAX_MESSAGE_CHARS` | No | `1000` | Maximum call message length. |
| `TTS_CHARS_PER_SECOND` | No | `12` | Duration/cost estimation rate. |

Built-in voices:

| ID | Language | Azure voice |
| --- | --- | --- |
| `bn-BD-female` | Bangla | `bn-BD-NabanitaNeural` |
| `bn-BD-male` | Bangla | `bn-BD-PradeepNeural` |
| `en-US-female` | English | `en-US-JennyNeural` |
| `en-US-male` | English | `en-US-GuyNeural` |

## Telephony

| Variable | Required | Default | Notes |
| --- | --- | --- | --- |
| `TELEPHONY_PROVIDER` | Yes | `mock` | `twilio`, `generic`, or `mock`. Mock is development only. |
| `TELEPHONY_API_URL` | Yes (generic) | — | Generic CPaaS create-call endpoint. |
| `TELEPHONY_API_KEY` | Yes (real) | — | Twilio auth token or generic bearer token. |
| `TELEPHONY_ACCOUNT_SID` | Yes (Twilio) | — | Twilio Account SID. |
| `TELEPHONY_FROM_NUMBER` | Yes (real) | — | Fixed caller ID in E.164 format. |
| `TELEPHONY_WEBHOOK_SECRET` | Yes (real) | — | Twilio auth token (also signs TwiML audio tokens) or generic HMAC secret. Change the placeholder in production. |
| `TELEPHONY_RATE_PER_MINUTE` | Yes | `0` | Actual provider rate from your contract. `0` disables holds/charges and shows “Rate not configured”. |
| `TELEPHONY_CURRENCY` | No | `USD` | Currency for wallet and rate display. |

Twilio status callbacks and the signed TwiML audio URL are generated automatically. Configure the
Twilio number's voice webhook only if you also need inbound voice handling; outbound calls carry
their own `Url` and `StatusCallback`.

Generic CPaaS contract:

```
POST {TELEPHONY_API_URL}
Authorization: Bearer {TELEPHONY_API_KEY}
{ "to", "from", "audio_url", "call_request_id", "status_callback_url", "webhook_url" }
-> { "id" | "call_id": "...", "status": "..." }

GET  {TELEPHONY_API_URL}/{call_id}
POST {TELEPHONY_API_URL}/{call_id}/terminate

POST /api/webhooks/telephony/generic
x-telephony-timestamp: <seconds>
x-telephony-signature: <hex HMAC-SHA256 of `${timestamp}.${rawBody}`>
{ "call_id", "status", "duration_seconds", "cost", "currency", "event_id", "call_request_id" }
```

## Queue

| Variable | Required | Default | Notes |
| --- | --- | --- | --- |
| `QUEUE_DRIVER` | Yes | `bullmq` | `bullmq` in production; `inline` is development-only. |
| `REDIS_URL` | Yes (bullmq) | — | e.g. `redis://localhost:6379` or `redis://redis:6379` in Compose. |
| `WORKER_CONCURRENCY` | No | `2` | BullMQ worker concurrency per worker process. |

## Limits and wallet

| Variable | Required | Default | Notes |
| --- | --- | --- | --- |
| `API_RATE_LIMIT_PER_MINUTE` | No | `120` | Per-IP API rate limit. |
| `WEBHOOK_MAX_AGE_SECONDS` | No | `300` | Replay window for timestamped webhook signatures. |
| `CALL_MIN_WALLET_BALANCE` | No | `0` | Extra balance buffer required in addition to the call estimate. |

## Seed and development scripts

| Variable | Required | Default | Notes |
| --- | --- | --- | --- |
| `SEED_ADMIN_EMAIL` | Seed | — | Development admin login. |
| `SEED_ADMIN_PASSWORD` | Seed | — | Minimum 8 characters. |
| `SEED_ADMIN_NAME` | No | `System Admin` | Profile display name. |
| `SEED_SENDER_NUMBER` | Seed | — | Authorized sender mobile number. |
| `SEED_RECIPIENT_NUMBER` | Seed | — | Test recipient created with recorded development consent. |
| `SEED_WALLET_BALANCE` | No | `0` | Idempotent initial wallet credit. |

`npm run e2e:dev` also accepts `E2E_API_URL` to override the API base URL for the check.

Seed data is for development only. The seed script refuses to run when `NODE_ENV=production`.

## Realtime AI voice (AVA speech-to-speech engine)

| Variable | Required | Default | Notes |
| --- | --- | --- | --- |
| `VOICE_PROVIDER` | No | `mock` | `openai_realtime` for live Bangla speech-to-speech; `mock` is development/testing only and refuses to start sessions in production. |
| `OPENAI_API_KEY` | Yes (openai_realtime) | — | Server-side only; never sent to the browser. |
| `OPENAI_BASE_URL` | No | `https://api.openai.com` | Override for proxies. |
| `OPENAI_REALTIME_MODEL` | No | `gpt-4o-realtime-preview` | Realtime speech-to-speech model. Can be overridden per agent (`agents.ai_model`). |
| `OPENAI_CHAT_MODEL` | No | `gpt-4o-mini` | Post-call summary model. |
| `OPENAI_TRANSCRIPTION_MODEL` | No | `gpt-4o-transcribe` | Customer-speech transcription model (Bangla). |
| `OPENROUTER_API_KEY` | No | — | Optional fallback LLM provider for summaries. |
| `OPENROUTER_BASE_URL` | No | `https://openrouter.ai/api/v1` | |
| `OPENROUTER_MODEL` | No | `openai/gpt-4o-mini` | |
| `VOICE_MEDIA_STREAM_SECRET` | Yes (openai_realtime) | — | HMAC secret for telephony media-stream websocket tokens. Generate with `openssl rand -base64 32`. |
| `VOICE_RATE_PER_MINUTE` | No | `0` | AI-voice usage rate. `0` means *not configured* — usage is recorded but not priced. |
| `TRANSCRIPTION_RATE_PER_MINUTE` | No | `0` | Transcription usage rate. |
| `RECORDING_STORAGE_RATE_PER_GB_MONTH` | No | `0` | Recording storage rate. |

## Cost tracking

- Every call records usage rows in `usage_logs` (telephony, AI voice, transcription,
  recording storage, LLM). Amounts use provider-reported costs where available,
  otherwise the configured rate above. Rates of `0` are treated as "not configured";
  the UI shows unpriced usage instead of inventing a price.
- Analytics endpoints: `GET /api/analytics/overview?days=30`,
  `GET /api/analytics/campaigns`, `GET /api/analytics/monthly?months=6`.

## Campaign dispatcher

Running campaigns are driven by a BullMQ repeatable `campaign-tick` job (every 60s)
in the worker process. With `QUEUE_DRIVER=inline` (development), the API runs an
in-process tick every 5 seconds. The tick enforces:

- allowed calling hours (`campaigns.allowed_hours`, evaluated in `Asia/Dhaka` time)
- `max_concurrency` per campaign
- retry limits with quadratic backoff (capped at 30 minutes) between attempts
- consent + Do-Not-Call re-checks (logged in `consent_logs`) before every dial
- duplicate-call prevention via deterministic per-attempt idempotency keys
- automatic campaign completion when no contacts remain pending or in flight
