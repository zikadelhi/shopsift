create or replace function public.consume_chat_session(
  p_install_id uuid,
  p_chat_id uuid,
  p_limit integer
)
returns table (
  allowed boolean,
  used integer,
  quota_limit integer,
  is_new boolean,
  consent_chat boolean
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_used integer;
  v_period_start date;
  v_current_period date;
  v_consent_chat boolean;
  v_session_exists boolean;
begin
  if p_limit <= 0 then
    raise exception 'Chat quota limit must be positive';
  end if;

  select i.chat_sessions_used, i.period_start, i.consent_chat
    into v_used, v_period_start, v_consent_chat
    from public.installs i
   where i.install_id = p_install_id
   for update;

  if not found then
    return query select false, 0, p_limit, false, false;
    return;
  end if;

  v_current_period := date_trunc('month', now() at time zone 'UTC')::date;
  if v_period_start < v_current_period then
    update public.installs
       set chat_sessions_used = 0,
           period_start = v_current_period
     where install_id = p_install_id
     returning chat_sessions_used, period_start
          into v_used, v_period_start;
  end if;

  select exists (
    select 1
      from public.chats c
     where c.id = p_chat_id
       and c.install_id = p_install_id
  ) into v_session_exists;

  if v_session_exists then
    return query select true, v_used, p_limit, false, v_consent_chat;
    return;
  end if;

  if exists (select 1 from public.chats c where c.id = p_chat_id) then
    return query select false, v_used, p_limit, false, v_consent_chat;
    return;
  end if;

  if v_used >= p_limit then
    return query select false, v_used, p_limit, false, v_consent_chat;
    return;
  end if;

  update public.installs
     set chat_sessions_used = chat_sessions_used + 1
   where install_id = p_install_id
   returning chat_sessions_used into v_used;

  insert into public.chats (id, install_id, messages)
  values (p_chat_id, p_install_id, '[]'::jsonb);

  return query select true, v_used, p_limit, true, v_consent_chat;
end;
$$;

revoke all on function public.consume_chat_session(uuid, uuid, integer)
  from public, anon, authenticated;
grant execute on function public.consume_chat_session(uuid, uuid, integer)
  to service_role;
