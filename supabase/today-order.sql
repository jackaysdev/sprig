-- sprig: two small updates. Run once in the Supabase SQL editor.

-- 1. Let the today list keep its own order when you drag to dos around in it.
alter table public.todos add column if not exists today_position double precision;

-- 2. Delete checked-off to dos 12 hours after they're checked off (was 24).
select cron.unschedule('sprig-clear-done')
where exists (select 1 from cron.job where jobname = 'sprig-clear-done');

select cron.schedule(
  'sprig-clear-done',
  '0 * * * *',
  $$delete from public.todos where is_done and completed_at < now() - interval '12 hours'$$
);
