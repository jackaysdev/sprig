-- sprig: the daily "to dos for today" notification skips things saved for tomorrow.
-- Run once in the Supabase SQL editor, after today-dates.sql.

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
