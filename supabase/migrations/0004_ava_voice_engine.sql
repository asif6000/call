-- ===========================================================================
-- AVA AI Calling Agent — voice engine, usage tracking, campaign dispatch
-- Applies on top of 0001..0003. Idempotent.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- contacts: master-spec fields (email, address, category, tags, DNC flag)
-- ---------------------------------------------------------------------------
alter table public.contacts
  add column if not exists email text,
  add column if not exists address text,
  add column if not exists category text,
  add column if not exists tags text[] not null default '{}',
  add column if not exists do_not_call boolean not null default false,
  add column if not exists dnc_reason text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'contacts_category_check'
  ) then
    alter table public.contacts
      add constraint contacts_category_check
      check (category in ('lead', 'customer', 'prospect', 'vip', 'other')) not valid;
  end if;
end $$;

create index if not exists contacts_tags_idx on public.contacts using gin (tags);
create index if not exists contacts_dnc_idx on public.contacts (do_not_call)
  where do_not_call = true;

-- ---------------------------------------------------------------------------
-- usage_logs: real usage records per call, per cost category.
-- Rates are configurable; amounts come from provider records or configured rates.
-- ---------------------------------------------------------------------------
create table if not exists public.usage_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  call_request_id uuid references public.call_requests(id) on delete cascade,
  campaign_id uuid references public.campaigns(id) on delete set null,
  usage_type text not null check (usage_type in ('telephony', 'ai_voice', 'transcription', 'recording_storage', 'llm')),
  provider text not null,
  quantity numeric(14, 4) not null default 0,
  unit text not null default 'seconds',
  rate_per_unit numeric(14, 6) not null default 0,
  amount numeric(14, 4) not null default 0,
  currency text not null default 'USD',
  source text not null default 'configured_rate' check (source in ('provider_record', 'configured_rate')),
  metadata jsonb,
  idempotency_key text not null unique,
  created_at timestamptz not null default now()
);

create index if not exists usage_logs_user_idx on public.usage_logs (user_id, created_at desc);
create index if not exists usage_logs_call_idx on public.usage_logs (call_request_id);
create index if not exists usage_logs_campaign_idx on public.usage_logs (campaign_id)
  where campaign_id is not null;
create index if not exists usage_logs_type_idx on public.usage_logs (usage_type, created_at desc);

alter table public.usage_logs enable row level security;

create policy usage_logs_owner on public.usage_logs for all using (
  public.is_admin(auth.uid()) or user_id = auth.uid()
) with check (
  public.is_admin(auth.uid()) or user_id = auth.uid()
);

-- ---------------------------------------------------------------------------
-- consent_logs: audit trail of every consent decision used to gate a call
-- ---------------------------------------------------------------------------
create table if not exists public.consent_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete set null,
  contact_id uuid references public.contacts(id) on delete set null,
  phone_number text not null,
  decision text not null check (decision in ('allowed', 'denied')),
  reason text,
  checked_at timestamptz not null default now()
);

create index if not exists consent_logs_phone_idx on public.consent_logs (phone_number, checked_at desc);

alter table public.consent_logs enable row level security;

create policy consent_logs_owner on public.consent_logs for all using (
  public.is_admin(auth.uid()) or user_id = auth.uid()
) with check (
  public.is_admin(auth.uid()) or user_id = auth.uid()
);

-- ---------------------------------------------------------------------------
-- call_schedules: per-campaign dispatch windows recorded by the scheduler
-- ---------------------------------------------------------------------------
create table if not exists public.call_schedules (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  dispatch_date date not null,
  window_start time not null default '09:00',
  window_end time not null default '21:00',
  dispatched_count integer not null default 0,
  completed_count integer not null default 0,
  created_at timestamptz not null default now(),
  unique (campaign_id, dispatch_date)
);

create index if not exists call_schedules_campaign_idx on public.call_schedules (campaign_id, dispatch_date desc);

alter table public.call_schedules enable row level security;

create policy call_schedules_owner on public.call_schedules for all using (
  exists (
    select 1 from public.campaigns c
    where c.id = campaign_id and (public.is_admin(auth.uid()) or c.user_id = auth.uid())
  )
) with check (
  exists (
    select 1 from public.campaigns c
    where c.id = campaign_id and (public.is_admin(auth.uid()) or c.user_id = auth.uid())
  )
);

-- ---------------------------------------------------------------------------
-- call_requests: realtime voice engine columns
-- ---------------------------------------------------------------------------
alter table public.call_requests
  add column if not exists conversation_mode text not null default 'scripted_audio'
    check (conversation_mode in ('scripted_audio', 'realtime'));

-- ---------------------------------------------------------------------------
-- Private bucket for call recordings (never public URLs; playback via signed URLs)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('call-recordings', 'call-recordings', false)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Dashboard/analytics helper: today's completed-call minutes for cost views
-- ---------------------------------------------------------------------------
create or replace function public.call_duration_seconds(call_request_id uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(cl.duration_seconds, 0)
  from public.call_logs cl
  where cl.call_request_id = call_request_id
$$;
