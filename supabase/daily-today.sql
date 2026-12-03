-- A daily notification at a time you choose, sent only if today still has open to dos.
-- Run this once in your Supabase project's SQL editor, after reminders.sql.

-- 1. The chosen time, and the device's time zone so it means that time wherever you set it.
create table if not exists public.user_settings (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  daily_time time,
  time_zone text not null default 'UTC',
  daily_last_sent date
);

alter table public.user_settings enable row level security;

drop policy if exists "own settings" on public.user_settings;
create policy "own settings" on public.user_settings
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- 2. Every minute, notify anyone whose time has just arrived. The five minute window means setting a
-- time that's already passed waits until tomorrow instead of firing right away.
create or replace function public.send_daily_today()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  due record;
  secret text := (select value from private.settings where key = 'push_secret');
begin
  if secret is null then
    return;
  end if;
  for due in
    select s.user_id, (now() at time zone s.time_zone)::date as local_date, open.total
    from public.user_settings s
    join pg_catalog.pg_timezone_names z on z.name = s.time_zone -- skips a time zone Postgres doesn't know
    cross join lateral (
      select count(*) as total from public.todos t
      where t.user_id = s.user_id and t.is_today and not t.is_done
        -- things saved for tomorrow don't count yet (needs today-dates.sql)
        and (t.today_on is null or t.today_on <= (now() at time zone s.time_zone)::date)
    ) open
    where s.daily_time is not null
      and open.total > 0
      and (now() at time zone s.time_zone)::time - s.daily_time >= interval '0'
      and (now() at time zone s.time_zone)::time - s.daily_time < interval '5 minutes'
      and s.daily_last_sent is distinct from (now() at time zone s.time_zone)::date
  loop
    update public.user_settings set daily_last_sent = due.local_date where user_id = due.user_id;
    perform net.http_post(
      url := 'https://hellosprig.vercel.app/api/push',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-sprig-secret', secret),
      body := jsonb_build_object(
        'title', case when due.total = 1 then '1 to do for today' else due.total || ' to dos for today' end,
        'todoId', 'daily-today',
        'subscriptions', coalesce((
          select jsonb_agg(jsonb_build_object('endpoint', p.endpoint, 'keys', jsonb_build_object('p256dh', p.p256dh, 'auth', p.auth)))
          from public.push_subscriptions p
          where p.user_id = due.user_id
        ), '[]'::jsonb)
      )
    );
  end loop;
end;
$$;

revoke execute on function public.send_daily_today() from public, anon, authenticated;

select cron.unschedule('sprig-daily-today')
where exists (select 1 from cron.job where jobname = 'sprig-daily-today');

select cron.schedule('sprig-daily-today', '* * * * *', 'select public.send_daily_today()');
