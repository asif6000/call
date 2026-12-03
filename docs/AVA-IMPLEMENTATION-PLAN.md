# AVA AI Calling Agent — Architecture Inspection & Implementation Plan

> Phase 1 deliverable. This document records what already exists in the repository, the gaps
> against the master specification, and the build order used to close them.

## 1. What already exists (inspection results)

The repository is a working npm-workspaces monorepo called **VoiceBridge** that a previous
build phase extended with the first AVA features:

| Area | Status | Notes |
| --- | --- | --- |
| Monorepo | ✅ | `apps/api` (Express + TS), `apps/web` (React 19 + Tailwind + shadcn-style UI), `packages/shared`, `supabase/migrations` |
| Database | ✅ 0001–0003 | `profiles`, `contacts`, `sms_commands`, `call_requests`, `call_logs`, `call_events`, `consent_records`, `wallets`, `wallet_transactions`, `blocked_numbers`, `system_settings`, `audit_logs`, plus AVA tables `agents`, `knowledge_base`, `campaigns`, `campaign_contacts`, `call_transcripts`, `call_recordings` — all with RLS |
| Auth | ✅ | Supabase Auth + JWT-verified API middleware, admin scoping, RLS |
| Telephony | ✅ | `TelephonyProvider` abstraction (`twilio` / `generic` / `mock`), webhook signature verification + event dedupe, one-way call playback via pre-generated TTS audio |
| TTS | ✅ | Azure / generic / mock providers, private Supabase Storage audio bucket, signed playback URLs |
| Queue | ✅ | BullMQ call queue + worker, wallet hold/settle, idempotency keys, production safety assertions (`assertProductionSafety`) |
| REST API | ✅ partial | auth, dashboard, agents, campaigns (create/start/status), contacts, calls, knowledge-base, settings, webhooks, wallet, blocked numbers |
| Web dashboard | ✅ partial | Sidebar sections: Dashboard, Make Call, AI Agents, Campaigns, SMS Commands, Call History, Contacts, Knowledge Base, Voice/SMS/Telephony settings, Wallet, Transactions, Blocked Numbers, System Settings |

## 2. Gaps against the master specification

1. **Realtime speech-to-speech** — the current engine plays a pre-recorded TTS message; there is
   no OpenAI Realtime conversation, no interruption handling, no VAD, no live transcript.
2. **Campaign execution engine** — campaigns can be created and "started" (which bulk-queues
   every contact at once) but there is no dispatcher that enforces allowed calling hours,
   max concurrency, retry limits with backoff, DNC/consent re-checks, or per-contact call
   limits over time.
3. **Usage & cost tracking** — no `usage_logs`; cost estimates exist for telephony only, no
   AI-voice / transcription / recording-storage cost tracking or analytics endpoints.
4. **Live Calls, Recordings, Analytics pages** — missing from the web dashboard; call detail
   transcript view missing; sidebar lacks "Live Calls", "Recordings", "Analytics".
5. **Contact fields** — `contacts` lacks email, address, category, tags, DNC flag
   (DNC is handled globally by `blocked_numbers`); CSV import/export exists for the old shape.
6. **Missing schema objects** — `usage_logs`, `consent_logs`, `call_schedules`; recordings
   storage bucket; indexes for campaign dispatch.
7. **Frontend stack deviation** — the master prompt asks for Vite + React Router; the existing
   dashboard is Next.js App Router with the same React 19 + TypeScript + Tailwind + shadcn/ui
   component approach. **Decision: keep and extend the existing Next.js dashboard.** Rebuilding
   it in Vite would duplicate ~20 working pages and destroy existing functionality, violating
   implementation rules 3 and 4. This can be revisited later without backend changes because
   all UI data flows through the REST API.
8. **OpenRouter fallback** — not wired for summaries/business reasoning.

## 3. Build order (remaining phases)

- **Phase A — Database (0004)**: `usage_logs`, `consent_logs`, `call_schedules`, contacts
  extensions (`email`, `address`, `category`, `tags[]`, `do_not_call`), campaign dispatch
  indexes, private `call-recordings` storage bucket.
- **Phase B — Realtime Bangla voice engine** (`apps/api/src/services/voice/`):
  - `SpeechSessionProvider` abstraction (`openai-realtime` implementation + `mock` for tests).
  - WebSocket media bridge at `/api/voice/media-stream` accepting telephony media streams
    (Twilio Media Streams protocol) and bridging bidirectional audio with the OpenAI Realtime
    API (server-side credentials only).
  - Session lifecycle: greet → converse → max-duration cap → graceful hang-up; per-turn
    transcript capture; post-call Bangla summary + outcome extraction (OpenAI, OpenRouter
    fallback); recording capture path.
- **Phase C — Campaign dispatcher**: BullMQ repeatable `campaign-tick` job; dispatch loop with
  allowed-hours window, global + per-campaign concurrency, retry limits and exponential
  backoff, DNC (blocked_numbers + contact.do_not_call) and consent re-checks, duplicate-call
  prevention via idempotency keys; update campaign start route to enqueue instead of
  bulk-dialing.
- **Phase D — Analytics & cost**: `usage_logs` writer (telephony / AI-voice / transcription /
  recording storage), `/api/analytics` endpoints (per-call, per-campaign, monthly), dashboard
  statistics from real records only.
- **Phase E — Web dashboard completion**: Live Calls, Recordings, Analytics pages, call-detail
  transcript view, AI settings section, sidebar regrouping to match the master spec's 10 items.
- **Phase F — Tests & docs**: unit tests for dispatcher logic, pricing, transcript summarizer,
  webhook dedupe; docs update (ENVIRONMENT.md, README).

## 3b. Progress log

- ✅ **Phase A** — migration `0004_ava_voice_engine.sql` (usage_logs, consent_logs,
  call_schedules, contacts extensions, realtime `conversation_mode`, private
  `call-recordings` storage bucket, dispatch indexes).
- ✅ **Phase B** — realtime voice engine (`apps/api/src/services/voice/`):
  OpenAI Realtime provider (G.711 µ-law both directions, server VAD, Bangla
  transcription, interruption handling), mock provider for dev/tests, Bangla
  instruction builder with the mandatory safety rules, session lifecycle with
  max-duration cap, transcript persistence, post-call Bangla summary + outcome
  extraction (OpenAI → OpenRouter fallback), Twilio Media Streams websocket bridge
  at `/api/voice/media-stream` with HMAC-token auth, TwiML `<Connect><Stream>`
  routing for realtime-mode calls.
- ✅ **Phase C** — campaign dispatcher (`runCampaignTick`): calling-hours window
  (Asia/Dhaka), per-campaign concurrency, retry limits with quadratic backoff,
  consent/DNC re-checks with `consent_logs`, deterministic per-attempt idempotency
  keys, automatic completion; repeatable BullMQ tick + inline-driver dev tick;
  campaign start route now validates and hands off to the dispatcher instead of
  bulk-dialing.
- ✅ **Phase D** — usage logging service + `/api/analytics/overview`,
  `/api/analytics/campaigns`, `/api/analytics/monthly`; telephony usage recorded
  from real provider webhook events (cost or configured rate; 0 = unpriced).
- ✅ **Phase E** — web: Live Calls, Recordings (authorized expiring playback,
  audited access, authorized deletion), Analytics pages; call-detail dialog now
  shows the transcript, AI summary/outcome, and recording playback; sidebar
  regrouped with Live Calls / Recordings / Analytics.
- ✅ **Phase F** — tests for dispatcher window/backoff/timezone, instruction
  builder safety rules, summary parser (42 tests passing across the suite);
  ENVIRONMENT.md and .env.example updated.

## 3c. Remaining work (next sessions)

- Apply migration 0004 to the Supabase project (`supabase db push`).
- Contact CSV import/export updates for the new fields (tags, category, DNC).
- Recording capture: store the mixed-call audio from the media bridge into the
  `call-recordings` bucket with disclosure enforcement before recording starts.
- Settings pages for AI (OpenAI/OpenRouter status + voice provider) — backend
  status already exposed via `config.providers.voice`.
- Load/soak test the dispatcher and realtime bridge against a small authorized
  contact list before enabling real campaigns.

## 4. Non-negotiable safety rules carried over from the existing codebase

- Never simulate a successful phone call; `mock` providers are dev/test only and rejected in
  production by `assertProductionSafety()`.
- Secrets (OpenAI, OpenRouter, SIP) stay in backend env / `system_settings.is_secret`; never
  sent to the browser.
- Webhooks are signature-verified and deduplicated by provider event ID.
- No call is placed without consent + DNC checks; this is re-verified in the dispatcher.
