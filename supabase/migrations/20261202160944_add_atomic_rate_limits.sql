-- Atomic PostgreSQL rate-limiting table and RPC for brute-force & abuse protection.
-- Restricted strictly to trusted server-side code (service_role).

create table if not exists public.rate_limits (
  bucket_key text primary key,
  window_start timestamptz not null default timezone('utc', now()),
  request_count integer not null default 1,
  updated_at timestamptz not null default timezone('utc', now()),

  constraint rate_limits_bucket_key_len
    check (char_length(bucket_key) between 3 and 160),
  constraint rate_limits_request_count_positive
    check (request_count >= 1)
);

create index if not exists rate_limits_window_start_idx
  on public.rate_limits (window_start);

alter table public.rate_limits enable row level security;
alter table public.rate_limits force row level security;

revoke all on table public.rate_limits from public, anon, authenticated;
grant select, insert, update, delete on table public.rate_limits to service_role;

create or replace function public.consume_rate_limit(
  p_bucket_key text,
  p_limit integer,
  p_window_seconds integer
)
returns table (
  allowed boolean,
  remaining integer,
  retry_after_seconds integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := timezone('utc', now());
  v_window_start timestamptz;
  v_count integer;
  v_reset_at timestamptz;
begin
  if p_limit <= 0 or p_window_seconds <= 0 then
    raise exception 'Invalid rate limit parameters';
  end if;

  insert into public.rate_limits (bucket_key, window_start, request_count, updated_at)
  values (p_bucket_key, v_now, 1, v_now)
  on conflict (bucket_key) do update
    set
      window_start = case
        when public.rate_limits.window_start + make_interval(secs => p_window_seconds) <= v_now
          then v_now
        else public.rate_limits.window_start
      end,
      request_count = case
        when public.rate_limits.window_start + make_interval(secs => p_window_seconds) <= v_now
          then 1
        else public.rate_limits.request_count + 1
      end,
      updated_at = v_now
  returning public.rate_limits.window_start, public.rate_limits.request_count
  into v_window_start, v_count;

  v_reset_at := v_window_start + make_interval(secs => p_window_seconds);

  if v_count > p_limit then
    return query select
      false,
      0,
      greatest(1, ceil(extract(epoch from (v_reset_at - v_now)))::integer);
  else
    return query select
      true,
      greatest(0, p_limit - v_count),
      0;
  end if;
end;
$$;

revoke all on function public.consume_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_rate_limit(text, integer, integer) to service_role;
