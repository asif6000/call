-- ===========================================================================
-- AVA AI Calling Agent additions
-- ===========================================================================

alter table public.call_requests
  add column if not exists agent_id uuid,
  add column if not exists campaign_id uuid,
  add column if not exists contact_id uuid,
  add column if not exists transcript text,
  add column if not exists summary text,
  add column if not exists outcome text,
  add column if not exists interest text;

create table if not exists public.agents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  description text,
  business_name text,
  business_information text,
  system_instructions text,
  greeting text,
  voice text,
  voice_speed numeric(4, 2) not null default 1.0,
  conversation_style text not null default 'professional',
  max_call_duration integer not null default 300,
  ending_instructions text,
  faqs jsonb not null default '[]'::jsonb,
  ai_model text,
  voice_provider text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists agents_user_idx on public.agents(user_id);
drop trigger if exists agents_updated_at on public.agents;
create trigger agents_updated_at before update on public.agents
for each row execute function public.set_updated_at();

create table if not exists public.knowledge_base (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  agent_id uuid references public.agents(id) on delete cascade,
  title text not null,
  content text not null,
  tags text[] not null default '{}',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists knowledge_agent_idx on public.knowledge_base(agent_id);
drop trigger if exists knowledge_base_updated_at on public.knowledge_base;
create trigger knowledge_base_updated_at before update on public.knowledge_base
for each row execute function public.set_updated_at();

create table if not exists public.campaigns (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  agent_id uuid references public.agents(id) on delete set null,
  name text not null,
  description text,
  status text not null default 'draft'
    check (status in ('draft', 'scheduled', 'running', 'paused', 'completed', 'cancelled')),
  scheduled_at timestamptz,
  allowed_hours jsonb not null default '{"start":"09:00","end":"21:00"}'::jsonb,
  retry_limit integer not null default 1,
  max_concurrency integer not null default 2,
  started_at timestamptz,
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists campaigns_user_idx on public.campaigns(user_id);
create index if not exists campaigns_status_idx on public.campaigns(status);
drop trigger if exists campaigns_updated_at on public.campaigns;
create trigger campaigns_updated_at before update on public.campaigns
for each row execute function public.set_updated_at();

create table if not exists public.campaign_contacts (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  contact_id uuid not null references public.contacts(id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'queued', 'calling', 'completed', 'failed', 'skipped')),
  attempts integer not null default 0,
  last_call_id uuid references public.call_requests(id) on delete set null,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (campaign_id, contact_id)
);

create index if not exists campaign_contacts_campaign_idx on public.campaign_contacts(campaign_id);
drop trigger if exists campaign_contacts_updated_at on public.campaign_contacts;
create trigger campaign_contacts_updated_at before update on public.campaign_contacts
for each row execute function public.set_updated_at();

create table if not exists public.call_transcripts (
  id uuid primary key default gen_random_uuid(),
  call_request_id uuid not null references public.call_requests(id) on delete cascade,
  role text not null check (role in ('agent', 'customer')),
  content text not null,
  timestamp_ms integer,
  created_at timestamptz not null default now()
);

create index if not exists call_transcripts_call_idx on public.call_transcripts(call_request_id, created_at);

create table if not exists public.call_recordings (
  id uuid primary key default gen_random_uuid(),
  call_request_id uuid not null references public.call_requests(id) on delete cascade,
  storage_path text not null,
  mime_type text not null default 'audio/mpeg',
  size_bytes bigint,
  disclosed boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists call_recordings_call_idx on public.call_recordings(call_request_id);

alter table public.call_requests
  add constraint call_requests_agent_fk foreign key (agent_id) references public.agents(id) on delete set null,
  add constraint call_requests_campaign_fk foreign key (campaign_id) references public.campaigns(id) on delete set null,
  add constraint call_requests_contact_fk foreign key (contact_id) references public.contacts(id) on delete set null;

-- RLS
alter table public.agents enable row level security;
alter table public.knowledge_base enable row level security;
alter table public.campaigns enable row level security;
alter table public.campaign_contacts enable row level security;
alter table public.call_transcripts enable row level security;
alter table public.call_recordings enable row level security;

create policy agents_owner on public.agents for all using (
  public.is_admin(auth.uid()) or user_id = auth.uid()
) with check (public.is_admin(auth.uid()) or user_id = auth.uid());

create policy knowledge_owner on public.knowledge_base for all using (
  public.is_admin(auth.uid()) or user_id = auth.uid()
) with check (public.is_admin(auth.uid()) or user_id = auth.uid());

create policy campaigns_owner on public.campaigns for all using (
  public.is_admin(auth.uid()) or user_id = auth.uid()
) with check (public.is_admin(auth.uid()) or user_id = auth.uid());

create policy campaign_contacts_owner on public.campaign_contacts for all using (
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

create policy call_transcripts_owner on public.call_transcripts for all using (
  exists (
    select 1 from public.call_requests cr
    where cr.id = call_request_id and (public.is_admin(auth.uid()) or cr.user_id = auth.uid())
  )
) with check (
  exists (
    select 1 from public.call_requests cr
    where cr.id = call_request_id and (public.is_admin(auth.uid()) or cr.user_id = auth.uid())
  )
);

create policy call_recordings_owner on public.call_recordings for all using (
  exists (
    select 1 from public.call_requests cr
    where cr.id = call_request_id and (public.is_admin(auth.uid()) or cr.user_id = auth.uid())
  )
) with check (
  exists (
    select 1 from public.call_requests cr
    where cr.id = call_request_id and (public.is_admin(auth.uid()) or cr.user_id = auth.uid())
  )
);
