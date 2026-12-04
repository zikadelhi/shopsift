create or replace function public.consume_rate_limit(
  p_install_id uuid,
  p_endpoint text,
  p_window_start timestamptz,
  p_limit integer
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  updated_count integer;
begin
  insert into public.rate_limits (install_id, endpoint, window_start, count)
  values (p_install_id, p_endpoint, date_trunc('minute', p_window_start), 1)
  on conflict (install_id, endpoint, window_start)
  do update set count = public.rate_limits.count + 1
  returning count into updated_count;

  return updated_count <= p_limit;
end;
$$;

revoke all on function public.consume_rate_limit(uuid, text, timestamptz, integer)
  from public, anon, authenticated;
grant execute on function public.consume_rate_limit(uuid, text, timestamptz, integer)
  to service_role;
