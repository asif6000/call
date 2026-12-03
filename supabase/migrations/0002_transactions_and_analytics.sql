-- ===========================================================================
-- Atomic call creation (call row + wallet reserve + timeline in one transaction)
-- and dashboard analytics.
-- ===========================================================================

create or replace function public.create_call_request_atomic(
  p_user_id uuid,
  p_sms_command_id uuid,
  p_recipient_number text,
  p_message text,
  p_language text,
  p_voice_id text,
  p_voice_speed numeric,
  p_requested_via text,
  p_consent_source text,
  p_estimated_seconds integer,
  p_estimated_cost numeric,
  p_held_amount numeric,
  p_idempotency_key text
)
returns public.call_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_call public.call_requests;
  v_id uuid := gen_random_uuid();
  v_held numeric(14, 2) := greatest(coalesce(p_held_amount, 0), 0);
begin
  if p_idempotency_key is null or length(p_idempotency_key) < 8 then
    raise exception 'IDEMPOTENCY_KEY_REQUIRED';
  end if;

  select * into v_call from public.call_requests
   where idempotency_key = p_idempotency_key;
  if found then
    return v_call;
  end if;

  insert into public.call_requests (
    id, user_id, sms_command_id, recipient_number, message, language,
    voice_id, voice_speed, status, requested_via, consent_source,
    estimated_seconds, estimated_cost, held_amount, idempotency_key
  ) values (
    v_id, p_user_id, p_sms_command_id, p_recipient_number, p_message, p_language,
    p_voice_id, coalesce(p_voice_speed, 1.0), 'queued', p_requested_via, p_consent_source,
    p_estimated_seconds, greatest(coalesce(p_estimated_cost, 0), 0), v_held, p_idempotency_key
  )
  returning * into v_call;

  if v_held > 0 then
    perform public.apply_wallet_transaction(
      p_user_id,
      -v_held,
      'call_reserve',
      'call:' || v_id::text || ':reserve',
      v_id::text,
      'Reserve for outbound call',
      false
    );
  end if;

  insert into public.call_events (call_request_id, status, detail)
  values (v_id, 'queued', 'Call request created and queued');

  return v_call;
exception
  when unique_violation then
    select * into v_call from public.call_requests
     where idempotency_key = p_idempotency_key;
    if found then
      return v_call;
    end if;
    raise;
end;
$$;

revoke all on function public.create_call_request_atomic(uuid, uuid, text, text, text, text, numeric, text, text, integer, numeric, numeric, text) from public;
grant execute on function public.create_call_request_atomic(uuid, uuid, text, text, text, text, numeric, text, text, integer, numeric, numeric, text) to service_role;

-- ---------------------------------------------------------------------------
-- Dashboard analytics. p_user_id = null means platform-wide (admin).
-- ---------------------------------------------------------------------------
create or replace function public.dashboard_stats(p_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_result jsonb;
begin
  with
  calls as (
    select * from public.call_requests
    where p_user_id is null or user_id = p_user_id
  ),
  sms as (
    select * from public.sms_commands
    where p_user_id is null or user_id = p_user_id
  ),
  logs as (
    select cl.*
    from public.call_logs cl
    join calls c on c.id = cl.call_request_id
  ),
  totals as (
    select
      (select count(*) from sms) as total_sms,
      (select count(*) from sms where processing_status = 'completed') as processed_sms,
      (select count(*) from sms where processing_status = 'rejected') as rejected_sms,
      (select count(*) from calls) as total_calls,
      (select count(*) from calls where status = 'answered') as answered_calls,
      (select count(*) from calls where status = 'completed') as completed_calls,
      (select count(*) from calls where status in ('failed', 'busy', 'no_answer')) as failed_calls,
      (select count(*) from calls where status = 'queued') as queued_calls,
      (select coalesce(sum(duration_seconds), 0) from logs) as total_duration,
      (select coalesce(sum(actual_cost), 0) from logs) as total_spending,
      (select coalesce(sum(balance), 0) from public.wallets
        where p_user_id is null or user_id = p_user_id) as wallet_balance
  ),
  days as (
    select generate_series(current_date - interval '13 days', current_date, interval '1 day')::date as day
  ),
  daily_calls as (
    select d.day,
      coalesce(count(c.id), 0)::int as calls,
      coalesce(count(c.id) filter (where c.status in ('answered', 'completed')), 0)::int as answered
    from days d
    left join calls c on c.created_at::date = d.day
    group by d.day order by d.day
  ),
  months as (
    select generate_series(date_trunc('month', current_date) - interval '5 months', date_trunc('month', current_date), interval '1 month') as month
  ),
  monthly_calls as (
    select to_char(m.month, 'YYYY-MM') as month,
      coalesce(count(c.id), 0)::int as calls,
      coalesce(count(c.id) filter (where c.status in ('answered', 'completed')), 0)::int as answered
    from months m
    left join calls c on date_trunc('month', c.created_at) = m.month
    group by m.month order by m.month
  ),
  sms_activity as (
    select d.day, coalesce(count(s.id), 0)::int as commands
    from days d
    left join sms s on s.received_at::date = d.day
    group by d.day order by d.day
  ),
  monthly_spending as (
    select to_char(m.month, 'YYYY-MM') as month,
      coalesce(sum(l.actual_cost), 0) as spending
    from months m
    left join calls c on date_trunc('month', c.created_at) = m.month
    left join logs l on l.call_request_id = c.id
    group by m.month order by m.month
  )
  select jsonb_build_object(
    'totals', (select to_jsonb(t) from totals t),
    'daily_calls', (select coalesce(jsonb_agg(to_jsonb(dc)), '[]'::jsonb) from daily_calls dc),
    'monthly_calls', (select coalesce(jsonb_agg(to_jsonb(mc)), '[]'::jsonb) from monthly_calls mc),
    'sms_activity', (select coalesce(jsonb_agg(to_jsonb(sa)), '[]'::jsonb) from sms_activity sa),
    'monthly_spending', (select coalesce(jsonb_agg(to_jsonb(ms)), '[]'::jsonb) from monthly_spending ms)
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function public.dashboard_stats(uuid) from public;
grant execute on function public.dashboard_stats(uuid) to service_role;
