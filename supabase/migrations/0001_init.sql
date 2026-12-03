-- ===========================================================================
-- VoiceBridge - initial schema
-- PostgreSQL / Supabase. Safe to run once on a fresh project.
-- ===========================================================================

set check_function_bodies = false;

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create or replace function public.is_admin(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = uid and p.role = 'admin'
  );
$$;

revoke all on function public.is_admin(uuid) from public;
grant execute on function public.is_admin(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  email text,
  role text not null default 'operator' check (role in ('admin', 'operator')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists profiles_updated_at on public.profiles;
create trigger profiles_updated_at before update on public.profiles
for each row execute function public.set_updated_at();

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, email, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
    new.email,
    'operator'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- authorized_senders : one phone number can only belong to one tenant
-- ---------------------------------------------------------------------------
create table if not exists public.authorized_senders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  phone_number text not null,
  label text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (phone_number)
);

create index if not exists authorized_senders_user_idx on public.authorized_senders (user_id);

drop trigger if exists authorized_senders_updated_at on public.authorized_senders;
create trigger authorized_senders_updated_at before update on public.authorized_senders
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- contacts
-- ---------------------------------------------------------------------------
create table if not exists public.contacts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  phone_number text not null,
  consent_status text not null default 'pending'
    check (consent_status in ('granted', 'revoked', 'pending')),
  consent_timestamp timestamptz,
  last_called_at timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, phone_number)
);

create index if not exists contacts_user_idx on public.contacts (user_id);
create index if not exists contacts_phone_idx on public.contacts (phone_number);

drop trigger if exists contacts_updated_at on public.contacts;
create trigger contacts_updated_at before update on public.contacts
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- sms_commands
-- ---------------------------------------------------------------------------
create table if not exists public.sms_commands (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete set null,
  provider text not null default 'generic',
  provider_message_id text not null,
  sender_number text not null,
  recipient_number text,
  message text not null,
  command_type text not null default 'UNKNOWN'
    check (command_type in ('CALL', 'STOP', 'UNKNOWN')),
  processing_status text not null default 'received'
    check (processing_status in ('received', 'rejected', 'queued', 'processing', 'completed', 'failed')),
  error_message text,
  idempotency_key text not null,
  raw_payload jsonb,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (provider, provider_message_id),
  unique (idempotency_key)
);

create index if not exists sms_commands_user_idx on public.sms_commands (user_id, received_at desc);
create index if not exists sms_commands_sender_idx on public.sms_commands (sender_number);
create index if not exists sms_commands_status_idx on public.sms_commands (processing_status);

-- ---------------------------------------------------------------------------
-- call_requests
-- ---------------------------------------------------------------------------
create table if not exists public.call_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  sms_command_id uuid references public.sms_commands(id) on delete set null,
  recipient_number text not null,
  message text not null,
  language text not null default 'bn' check (language in ('bn', 'en')),
  voice_id text not null,
  voice_speed numeric(4, 2) not null default 1.0,
  status text not null default 'queued'
    check (status in ('queued', 'processing', 'ringing', 'answered', 'completed', 'busy', 'no_answer', 'failed', 'cancelled')),
  requested_via text not null default 'dashboard' check (requested_via in ('dashboard', 'sms')),
  consent_source text,
  provider text,
  estimated_seconds integer,
  estimated_cost numeric(14, 2) not null default 0,
  held_amount numeric(14, 2) not null default 0,
  actual_cost numeric(14, 2),
  error_message text,
  idempotency_key text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (idempotency_key)
);

create index if not exists call_requests_user_idx on public.call_requests (user_id, created_at desc);
create index if not exists call_requests_status_idx on public.call_requests (status);
create index if not exists call_requests_sms_idx on public.call_requests (sms_command_id);

drop trigger if exists call_requests_updated_at on public.call_requests;
create trigger call_requests_updated_at before update on public.call_requests
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- call_logs : one live log row per call request (upserted by provider call id)
-- ---------------------------------------------------------------------------
create table if not exists public.call_logs (
  id uuid primary key default gen_random_uuid(),
  call_request_id uuid not null references public.call_requests(id) on delete cascade,
  provider text,
  provider_call_id text,
  status text not null default 'queued'
    check (status in ('queued', 'processing', 'ringing', 'answered', 'completed', 'busy', 'no_answer', 'failed', 'cancelled')),
  duration_seconds integer,
  started_at timestamptz,
  answered_at timestamptz,
  ended_at timestamptz,
  actual_cost numeric(14, 2),
  charged boolean not null default false,
  failure_reason text,
  provider_payload jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (call_request_id)
);

create index if not exists call_logs_provider_call_idx on public.call_logs (provider_call_id);

drop trigger if exists call_logs_updated_at on public.call_logs;
create trigger call_logs_updated_at before update on public.call_logs
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- call_events : processing timeline
-- ---------------------------------------------------------------------------
create table if not exists public.call_events (
  id uuid primary key default gen_random_uuid(),
  call_request_id uuid not null references public.call_requests(id) on delete cascade,
  status text not null,
  detail text,
  created_at timestamptz not null default now()
);

create index if not exists call_events_call_idx on public.call_events (call_request_id, created_at);

-- ---------------------------------------------------------------------------
-- generated_audio
-- ---------------------------------------------------------------------------
create table if not exists public.generated_audio (
  id uuid primary key default gen_random_uuid(),
  call_request_id uuid references public.call_requests(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  storage_path text not null,
  provider text not null,
  voice_id text not null,
  duration_seconds numeric(10, 2) not null,
  mime_type text not null,
  size_bytes integer not null,
  created_at timestamptz not null default now()
);

create index if not exists generated_audio_user_idx on public.generated_audio (user_id);
create index if not exists generated_audio_call_idx on public.generated_audio (call_request_id);

-- ---------------------------------------------------------------------------
-- consent_records
-- ---------------------------------------------------------------------------
create table if not exists public.consent_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete set null,
  phone_number text not null,
  consent_status text not null check (consent_status in ('granted', 'revoked')),
  consent_source text not null,
  consent_timestamp timestamptz not null default now(),
  revoked_at timestamptz,
  metadata jsonb,
  created_at timestamptz not null default now()
);

create index if not exists consent_records_phone_idx on public.consent_records (phone_number, consent_timestamp desc);
create index if not exists consent_records_user_idx on public.consent_records (user_id, phone_number);

-- ---------------------------------------------------------------------------
-- wallets / wallet_transactions
-- ---------------------------------------------------------------------------
create table if not exists public.wallets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles(id) on delete cascade,
  balance numeric(14, 2) not null default 0,
  currency text not null default 'USD',
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table if not exists public.wallet_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  transaction_type text not null
    check (transaction_type in ('topup', 'call_reserve', 'call_charge', 'refund', 'adjustment')),
  amount numeric(14, 2) not null,
  balance_after numeric(14, 2) not null,
  currency text not null default 'USD',
  reference_id text,
  description text,
  idempotency_key text not null unique,
  created_at timestamptz not null default now()
);

create index if not exists wallet_transactions_user_idx on public.wallet_transactions (user_id, created_at desc);
create index if not exists wallet_transactions_ref_idx on public.wallet_transactions (reference_id);

-- ---------------------------------------------------------------------------
-- blocked_numbers
-- ---------------------------------------------------------------------------
create table if not exists public.blocked_numbers (
  id uuid primary key default gen_random_uuid(),
  phone_number text not null unique,
  reason text,
  blocked_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- provider_webhooks idempotency
-- ---------------------------------------------------------------------------
create table if not exists public.provider_webhooks (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  event_id text not null,
  event_type text,
  payload jsonb,
  processed_at timestamptz,
  error_message text,
  created_at timestamptz not null default now(),
  unique (provider, event_id)
);

-- ---------------------------------------------------------------------------
-- system_settings
-- ---------------------------------------------------------------------------
create table if not exists public.system_settings (
  id uuid primary key default gen_random_uuid(),
  setting_key text not null unique,
  setting_value text,
  is_secret boolean not null default false,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- audit_logs
-- ---------------------------------------------------------------------------
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete set null,
  action text not null,
  entity_type text,
  entity_id text,
  metadata jsonb,
  ip_address text,
  created_at timestamptz not null default now()
);

create index if not exists audit_logs_user_idx on public.audit_logs (user_id, created_at desc);
create index if not exists audit_logs_action_idx on public.audit_logs (action);

-- ---------------------------------------------------------------------------
-- Wallet RPC: single atomic ledger operation
-- amount is positive for credit, negative for debit.
-- ---------------------------------------------------------------------------
create or replace function public.apply_wallet_transaction(
  p_user_id uuid,
  p_amount numeric,
  p_type text,
  p_idempotency_key text,
  p_reference_id text default null,
  p_description text default null,
  p_allow_negative boolean default false
)
returns public.wallet_transactions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tx public.wallet_transactions;
  v_balance numeric(14, 2);
  v_currency text;
begin
  if p_idempotency_key is null or length(p_idempotency_key) < 8 then
    raise exception 'IDEMPOTENCY_KEY_REQUIRED';
  end if;
  if p_type not in ('topup', 'call_reserve', 'call_charge', 'refund', 'adjustment') then
    raise exception 'INVALID_TRANSACTION_TYPE';
  end if;

  select * into v_tx from public.wallet_transactions
   where idempotency_key = p_idempotency_key;
  if found then
    return v_tx;
  end if;

  insert into public.wallets (user_id, balance)
  values (p_user_id, 0)
  on conflict (user_id) do nothing;

  select balance, currency into v_balance, v_currency
    from public.wallets where user_id = p_user_id for update;

  if v_balance is null then
    raise exception 'WALLET_NOT_FOUND';
  end if;

  v_balance := v_balance + p_amount;
  if v_balance < 0 and not p_allow_negative then
    raise exception 'INSUFFICIENT_BALANCE';
  end if;

  update public.wallets
     set balance = v_balance, updated_at = now()
   where user_id = p_user_id;

  insert into public.wallet_transactions
    (user_id, transaction_type, amount, balance_after, currency, reference_id, description, idempotency_key)
  values
    (p_user_id, p_type, p_amount, v_balance, v_currency, p_reference_id, p_description, p_idempotency_key)
  returning * into v_tx;

  return v_tx;
exception
  when unique_violation then
    select * into v_tx from public.wallet_transactions
     where idempotency_key = p_idempotency_key;
    return v_tx;
end;
$$;

revoke all on function public.apply_wallet_transaction(uuid, numeric, text, text, text, text, boolean) from public;
grant execute on function public.apply_wallet_transaction(uuid, numeric, text, text, text, text, boolean) to service_role;

-- ---------------------------------------------------------------------------
-- Settle a call: releases the reserve and records the real charge atomically.
-- The reserve was already debited when the call was created.
-- ---------------------------------------------------------------------------
create or replace function public.settle_call_wallet(
  p_user_id uuid,
  p_call_request_id uuid,
  p_held numeric,
  p_actual numeric,
  p_outcome text,
  p_description text default null
)
returns public.wallets
language plpgsql
security definer
set search_path = public
as $$
declare
  v_wallet public.wallets;
  v_refund_key text := 'call:' || p_call_request_id::text || ':release';
  v_charge_key text := 'call:' || p_call_request_id::text || ':charge';
  v_actual numeric(14, 2) := greatest(coalesce(p_actual, 0), 0);
  v_held numeric(14, 2) := greatest(coalesce(p_held, 0), 0);
  v_delta numeric(14, 2);
  v_balance numeric(14, 2);
  v_exists boolean;
begin
  if p_outcome not in ('completed', 'failed') then
    raise exception 'INVALID_OUTCOME';
  end if;

  insert into public.wallets (user_id, balance)
  values (p_user_id, 0)
  on conflict (user_id) do nothing;

  select * into v_wallet from public.wallets where user_id = p_user_id for update;
  v_balance := v_wallet.balance;

  select exists (
    select 1 from public.wallet_transactions
    where idempotency_key in (v_refund_key, v_charge_key)
  ) into v_exists;
  if v_exists then
    return v_wallet;
  end if;

  if p_outcome = 'failed' then
    if v_held > 0 then
      v_balance := v_balance + v_held;
      update public.wallets set balance = v_balance, updated_at = now() where user_id = p_user_id;
      insert into public.wallet_transactions
        (user_id, transaction_type, amount, balance_after, currency, reference_id, description, idempotency_key)
      values
        (p_user_id, 'refund', v_held, v_balance, v_wallet.currency, p_call_request_id::text,
         coalesce(p_description, 'Call failed - reserve released'), v_refund_key);
    end if;
  else
    -- release reserve then charge actual; net = held - actual
    if v_held > 0 then
      v_balance := v_balance + v_held;
      update public.wallets set balance = v_balance, updated_at = now() where user_id = p_user_id;
      insert into public.wallet_transactions
        (user_id, transaction_type, amount, balance_after, currency, reference_id, description, idempotency_key)
      values
        (p_user_id, 'refund', v_held, v_balance, v_wallet.currency, p_call_request_id::text,
         'Release call reserve', v_refund_key);
    end if;

    if v_actual > 0 then
      v_balance := v_balance - v_actual;
      update public.wallets set balance = v_balance, updated_at = now() where user_id = p_user_id;
      insert into public.wallet_transactions
        (user_id, transaction_type, amount, balance_after, currency, reference_id, description, idempotency_key)
      values
        (p_user_id, 'call_charge', -v_actual, v_balance, v_wallet.currency, p_call_request_id::text,
         coalesce(p_description, 'Call charge'), v_charge_key);
    end if;
  end if;

  select * into v_wallet from public.wallets where user_id = p_user_id;
  return v_wallet;
end;
$$;

revoke all on function public.settle_call_wallet(uuid, uuid, numeric, numeric, text, text) from public;
grant execute on function public.settle_call_wallet(uuid, uuid, numeric, numeric, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- Row Level Security: clients read only their own data; writes go via API
-- (service role). No INSERT/UPDATE/DELETE policies for authenticated users.
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.authorized_senders enable row level security;
alter table public.contacts enable row level security;
alter table public.sms_commands enable row level security;
alter table public.call_requests enable row level security;
alter table public.call_logs enable row level security;
alter table public.call_events enable row level security;
alter table public.generated_audio enable row level security;
alter table public.consent_records enable row level security;
alter table public.wallets enable row level security;
alter table public.wallet_transactions enable row level security;
alter table public.blocked_numbers enable row level security;
alter table public.provider_webhooks enable row level security;
alter table public.system_settings enable row level security;
alter table public.audit_logs enable row level security;

drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles
  for select using (id = auth.uid() or public.is_admin(auth.uid()));

drop policy if exists authorized_senders_select_own on public.authorized_senders;
create policy authorized_senders_select_own on public.authorized_senders
  for select using (user_id = auth.uid() or public.is_admin(auth.uid()));

drop policy if exists contacts_select_own on public.contacts;
create policy contacts_select_own on public.contacts
  for select using (user_id = auth.uid() or public.is_admin(auth.uid()));

drop policy if exists sms_commands_select_own on public.sms_commands;
create policy sms_commands_select_own on public.sms_commands
  for select using (user_id = auth.uid() or public.is_admin(auth.uid()));

drop policy if exists call_requests_select_own on public.call_requests;
create policy call_requests_select_own on public.call_requests
  for select using (user_id = auth.uid() or public.is_admin(auth.uid()));

drop policy if exists call_logs_select_own on public.call_logs;
create policy call_logs_select_own on public.call_logs
  for select using (
    exists (
      select 1 from public.call_requests cr
      where cr.id = call_logs.call_request_id
        and (cr.user_id = auth.uid() or public.is_admin(auth.uid()))
    )
  );

drop policy if exists call_events_select_own on public.call_events;
create policy call_events_select_own on public.call_events
  for select using (
    exists (
      select 1 from public.call_requests cr
      where cr.id = call_events.call_request_id
        and (cr.user_id = auth.uid() or public.is_admin(auth.uid()))
    )
  );

drop policy if exists generated_audio_select_own on public.generated_audio;
create policy generated_audio_select_own on public.generated_audio
  for select using (user_id = auth.uid() or public.is_admin(auth.uid()));

drop policy if exists consent_records_select_own on public.consent_records;
create policy consent_records_select_own on public.consent_records
  for select using (user_id = auth.uid() or public.is_admin(auth.uid()));

drop policy if exists wallets_select_own on public.wallets;
create policy wallets_select_own on public.wallets
  for select using (user_id = auth.uid() or public.is_admin(auth.uid()));

drop policy if exists wallet_transactions_select_own on public.wallet_transactions;
create policy wallet_transactions_select_own on public.wallet_transactions
  for select using (user_id = auth.uid() or public.is_admin(auth.uid()));

drop policy if exists blocked_numbers_select_admin on public.blocked_numbers;
create policy blocked_numbers_select_admin on public.blocked_numbers
  for select using (public.is_admin(auth.uid()));

drop policy if exists provider_webhooks_select_admin on public.provider_webhooks;
create policy provider_webhooks_select_admin on public.provider_webhooks
  for select using (public.is_admin(auth.uid()));

drop policy if exists system_settings_select_admin on public.system_settings;
create policy system_settings_select_admin on public.system_settings
  for select using (public.is_admin(auth.uid()));

drop policy if exists audit_logs_select_admin on public.audit_logs;
create policy audit_logs_select_admin on public.audit_logs
  for select using (public.is_admin(auth.uid()));

-- ---------------------------------------------------------------------------
-- Storage bucket for generated audio (private). API creates signed URLs.
-- ---------------------------------------------------------------------------
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('call-audio', 'call-audio', false, 10485760, array['audio/wav', 'audio/mpeg', 'audio/ogg', 'audio/x-wav'])
    on conflict (id) do update set public = false;
  end if;
end;
$$;
