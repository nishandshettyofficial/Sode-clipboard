-- Enable pg_cron and pg_net (when available on the project plan) and schedule
-- the cleanup-expired Edge Function to run every minute (* * * * *).

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron')
     and exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_cron with schema extensions;
    create extension if not exists pg_net with schema extensions;

    perform cron.unschedule('sode_clipboard_cleanup_every_minute')
    where exists (
      select 1 from cron.job where jobname = 'sode_clipboard_cleanup_every_minute'
    );

    perform cron.schedule(
      'sode_clipboard_cleanup_every_minute',
      '* * * * *',
      $cron$
        select net.http_post(
          url := 'https://vfnymbrgkqpwjkycbufi.supabase.co/functions/v1/cleanup-expired',
          headers := '{"Content-Type":"application/json"}'::jsonb,
          body := '{}'::jsonb
        );
      $cron$
    );
  else
    raise notice 'pg_cron or pg_net is not available on this plan; use POST /api/clipboard/cleanup or the cleanup-expired Edge Function.';
  end if;
end
$$;
